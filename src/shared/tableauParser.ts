/**
 * @file tableauParser.ts
 * @author Ruaidhrí Maxwell
 * @description Deterministic XML & ZIP parser for Tableau workbooks (.twb, .twbx)
 * and data source files (.tds, .tdsx). Builds normalized metadata catalogs and
 * directed data lineage graphs for both the browser dashboard and the Node.js CLI.
 */

import JSZip from 'jszip';
import { XMLParser } from 'fast-xml-parser';
import type {
  ConsolidatedReportBundle,
  CustomSqlBlock,
  LineageEdge,
  LineageNode,
  ParameterMember,
  TableauCalculatedField,
  TableauConnection,
  TableauDashboard,
  TableauDataSource,
  TableauDocument,
  TableauFileFormat,
  TableauParameter,
  TableauRawField,
  TableauWorksheet,
} from './tableauTypes.ts';

const MAX_UNCOMPRESSED_XML_BYTES = 64 * 1024 * 1024;

/** Normalizes any XML parser child node (single object, array, or undefined) into an array. */
function asArray<T>(val: T | T[] | undefined | null): T[] {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

/** Strips surrounding Tableau brackets `[Field Name]` when creating display labels. */
function cleanBrackets(raw: string | undefined): string {
  if (!raw) return '';
  const trimmed = String(raw).trim();
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

/** Ensures a field identifier always has `[Name]` format for matching. */
function ensureBrackets(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) return trimmed;
  return `[${trimmed}]`;
}

/** Creates a deterministic short slug/ID safe for DOM & graph references. */
function makeId(prefix: string, ...parts: string[]): string {
  const joined = parts.join('::');
  let hash = 2166136261;
  for (let i = 0; i < joined.length; i += 1) {
    hash ^= joined.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${prefix}_${(hash >>> 0).toString(36)}`;
}

/** Extracts text inside Tableau `<desc><formatted-text><run>...</run></formatted-text></desc>` nodes. */
function extractDescriptionText(node: Record<string, unknown> | undefined): string {
  if (!node) return '';
  const desc = node['desc'] as Record<string, unknown> | undefined;
  if (!desc) return '';
  const formatted = desc['formatted-text'] as Record<string, unknown> | undefined;
  if (!formatted) {
    return typeof desc['#text'] === 'string' ? desc['#text'].trim() : '';
  }
  const runs = asArray(formatted['run'] as unknown);
  const chunks: string[] = [];
  for (const run of runs) {
    if (typeof run === 'string') {
      chunks.push(run);
    } else if (run && typeof run === 'object') {
      const textVal = (run as Record<string, unknown>)['#text'];
      if (typeof textVal === 'string') chunks.push(textVal);
    }
  }
  return chunks.join('').trim();
}

/** Unescapes Tableau XML numeric/entity sequences inside formula strings if any remain. */
function normalizeFormula(formula: unknown): string {
  if (typeof formula !== 'string') return '';
  return formula
    .replace(/\r\n/g, '\n')
    .replace(/&#10;/g, '\n')
    .replace(/&#13;/g, '')
    .trim();
}

/** Detects LOD expression keywords inside a Tableau formula. */
function detectLod(formula: string): { hasLod: boolean; lodType: string } {
  const matches = new Set<string>();
  const regex = /\{\s*(FIXED|INCLUDE|EXCLUDE)\b/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(formula)) !== null) {
    matches.add(match[1].toUpperCase());
  }
  return {
    hasLod: matches.size > 0,
    lodType: Array.from(matches).join(', '),
  };
}

/** Detects Tableau Table Calculation functions inside a formula. */
function detectTableCalc(formula: string): boolean {
  const tableCalcRegex =
    /\b(WINDOW_SUM|WINDOW_AVG|WINDOW_MIN|WINDOW_MAX|WINDOW_COUNT|WINDOW_MEDIAN|WINDOW_STDEV|WINDOW_VAR|RUNNING_SUM|RUNNING_AVG|RUNNING_COUNT|RUNNING_MAX|RUNNING_MIN|INDEX|FIRST|LAST|SIZE|LOOKUP|PREVIOUS_VALUE|RANK|RANK_DENSE|RANK_MODIFIED|RANK_PERCENTILE|RANK_UNIQUE|SCRIPT_BOOL|SCRIPT_INT|SCRIPT_REAL|SCRIPT_STR|TOTAL)\s*\(/i;
  return tableCalcRegex.test(formula);
}

/**
 * Extracts bracketed field & parameter tokens from a Tableau formula.
 * Handles `[Field]`, `[Datasource].[Field]`, and `[Parameters].[Param]`.
 */
function extractFormulaReferences(formula: string): {
  fieldTokens: string[];
  parameterTokens: string[];
} {
  const fieldTokens = new Set<string>();
  const parameterTokens = new Set<string>();

  // Match [Parameters].[Param Name]
  const paramRegex = /\[Parameters\]\.\[([^\]]+)\]/gi;
  let paramMatch: RegExpExecArray | null;
  while ((paramMatch = paramRegex.exec(formula)) !== null) {
    parameterTokens.add(`[${paramMatch[1]}]`);
  }

  // Match qualified [Datasource].[Field]
  const qualifiedRegex = /\[([^\]]+)\]\.\[([^\]]+)\]/g;
  const cleanedFormula = formula.replace(qualifiedRegex, (_full, ds, col) => {
    if (String(ds).toLowerCase() === 'parameters') {
      parameterTokens.add(`[${col}]`);
    } else {
      fieldTokens.add(`[${col}]`);
    }
    return ' ';
  });

  // Match standalone [Field Name]
  const singleRegex = /\[([^\]]+)\]/g;
  let singleMatch: RegExpExecArray | null;
  while ((singleMatch = singleRegex.exec(cleanedFormula)) !== null) {
    fieldTokens.add(`[${singleMatch[1]}]`);
  }

  return {
    fieldTokens: Array.from(fieldTokens),
    parameterTokens: Array.from(parameterTokens),
  };
}

/** Recursively walks `<connection>` and `<named-connection>` elements to extract connection specs. */
function extractConnections(
  connNode: Record<string, unknown> | undefined,
  dsCaption: string
): TableauConnection[] {
  if (!connNode) return [];
  const results: TableauConnection[] = [];

  const visit = (node: Record<string, unknown>, captionHint?: string) => {
    const connClass = String(node['@_class'] ?? '');
    const namedConns = asArray(
      (node['named-connections'] as Record<string, unknown> | undefined)?.['named-connection'] as
        | Record<string, unknown>
        | Record<string, unknown>[]
        | undefined
    );

    if (namedConns.length > 0) {
      for (const nc of namedConns) {
        const ncCaption = String(nc['@_caption'] ?? nc['@_name'] ?? dsCaption);
        const innerConn = nc['connection'] as Record<string, unknown> | undefined;
        if (innerConn) {
          visit(innerConn, ncCaption);
        }
      }
    }

    // Skip empty federated wrapper nodes that have no server/dbname/filename of their own
    const hasDetails =
      connClass !== 'federated' ||
      Boolean(node['@_server'] || node['@_dbname'] || node['@_filename']);

    if (connClass && hasDetails) {
      const server = String(node['@_server'] ?? '');
      const dbname = String(node['@_dbname'] ?? '');
      const filename = String(node['@_filename'] ?? '');
      const isPublished = connClass === 'sqlproxy';
      results.push({
        id: makeId('conn', dsCaption, connClass, server, dbname, filename, String(results.length)),
        name: String(node['@_name'] ?? captionHint ?? dsCaption),
        caption: captionHint ?? dsCaption,
        connectionClass: connClass,
        server,
        dbname,
        schema: String(node['@_schema'] ?? ''),
        warehouse: String(node['@_warehouse'] ?? ''),
        port: String(node['@_port'] ?? ''),
        username: String(node['@_username'] ?? ''),
        filename,
        authentication: String(node['@_authentication'] ?? ''),
        isPublished,
      });
    }
  };

  visit(connNode, dsCaption);
  return results;
}

/** Recursively walks `<relation>` and `<object-graph>` nodes to extract physical tables & Custom SQL. */
function extractRelationsAndSql(
  dsNode: Record<string, unknown>,
  workbookName: string,
  dsCaption: string
): { tables: string[]; customSqls: CustomSqlBlock[] } {
  const tables = new Set<string>();
  const customSqls: CustomSqlBlock[] = [];
  const seenSql = new Set<string>();

  const walkRelation = (rel: Record<string, unknown> | undefined) => {
    if (!rel || typeof rel !== 'object') return;
    const relType = String(rel['@_type'] ?? '');
    const relName = String(rel['@_name'] ?? 'Custom SQL Query');
    const relTable = String(rel['@_table'] ?? '');
    const connRef = String(rel['@_connection'] ?? '');

    if (relType === 'text') {
      const sqlText =
        typeof rel['#text'] === 'string'
          ? rel['#text'].trim()
          : typeof rel['#cdata'] === 'string'
            ? rel['#cdata'].trim()
            : '';
      if (sqlText && !seenSql.has(`${relName}::${sqlText}`)) {
        seenSql.add(`${relName}::${sqlText}`);
        customSqls.push({
          id: makeId('sql', workbookName, dsCaption, relName, sqlText.slice(0, 64)),
          workbookName,
          datasourceName: dsCaption,
          connectionName: connRef || dsCaption,
          name: relName,
          sql: sqlText,
        });
      }
    } else if (relType === 'table' && relTable) {
      tables.add(cleanBrackets(relTable));
    } else if (relTable && relType !== 'join' && relType !== 'union') {
      tables.add(cleanBrackets(relTable));
    }

    const nestedRels = asArray(
      rel['relation'] as Record<string, unknown> | Record<string, unknown>[] | undefined
    );
    for (const child of nestedRels) {
      walkRelation(child);
    }
  };

  const connNode = dsNode['connection'] as Record<string, unknown> | undefined;
  if (connNode) {
    for (const rel of asArray(
      connNode['relation'] as Record<string, unknown> | Record<string, unknown>[] | undefined
    )) {
      walkRelation(rel);
    }
  }

  // Modern Tableau object-graph logical tables (2020.2+)
  const objectGraph = dsNode['object-graph'] as Record<string, unknown> | undefined;
  const objects = asArray(
    (objectGraph?.['objects'] as Record<string, unknown> | undefined)?.['object'] as
      | Record<string, unknown>
      | Record<string, unknown>[]
      | undefined
  );
  for (const obj of objects) {
    const objCaption = String(obj['@_caption'] ?? '');
    if (objCaption) tables.add(objCaption);
    const props = obj['properties'] as Record<string, unknown> | undefined;
    const rel = props?.['relation'] as Record<string, unknown> | undefined;
    if (rel) walkRelation(rel);
  }

  return {
    tables: Array.from(tables),
    customSqls,
  };
}

/** Builds folder membership lookup map (`[Field]` -> `Folder Name`) from `<folders-common>`. */
function extractFolderMap(dsNode: Record<string, unknown>): Map<string, string> {
  const folderMap = new Map<string, string>();
  const foldersContainer = dsNode['folders-common'] as Record<string, unknown> | undefined;
  const folders = asArray(
    foldersContainer?.['folder'] as Record<string, unknown> | Record<string, unknown>[] | undefined
  );
  for (const folder of folders) {
    const folderName = String(folder['@_name'] ?? '');
    if (!folderName) continue;
    const items = asArray(
      folder['folder-item'] as Record<string, unknown> | Record<string, unknown>[] | undefined
    );
    for (const item of items) {
      const itemName = String(item['@_name'] ?? '');
      if (itemName) {
        folderMap.set(ensureBrackets(itemName), folderName);
      }
    }
  }
  return folderMap;
}

/**
 * Safely unpacks `.twbx` or `.tdsx` ZIP buffers and locates the inner XML file.
 * Protects against path traversal entries and oversized uncompressed payloads.
 */
async function extractXmlFromArchive(
  buffer: ArrayBuffer | Uint8Array,
  expectedExtensions: string[]
): Promise<{ xmlText: string; innerFileName: string }> {
  const zip = await JSZip.loadAsync(buffer);
  const candidates = Object.keys(zip.files).filter((entryName) => {
    const entry = zip.files[entryName];
    if (entry.dir) return false;
    if (entryName.includes('..')) return false;
    const lower = entryName.toLowerCase();
    return expectedExtensions.some((ext) => lower.endsWith(ext));
  });

  if (candidates.length === 0) {
    throw new Error(
      `Archive does not contain a valid Tableau XML file (${expectedExtensions.join(' or ')}).`
    );
  }

  // Prefer root-level file if multiple exist
  candidates.sort((a, b) => a.split('/').length - b.split('/').length);
  const chosen = zip.files[candidates[0]];
  const uint8 = await chosen.async('uint8array');
  if (uint8.byteLength > MAX_UNCOMPRESSED_XML_BYTES) {
    throw new Error('Tableau XML exceeds the 64 MB safety limit.');
  }

  const decoder = new TextDecoder('utf-8');
  return {
    xmlText: decoder.decode(uint8),
    innerFileName: candidates[0],
  };
}

/**
 * Parses a Tableau file buffer or string into a normalized `TableauDocument`.
 * Supports `.twb`, `.twbx`, `.tds`, and `.tdsx`.
 */
export async function parseTableauFile(
  fileName: string,
  content: ArrayBuffer | Uint8Array | string
): Promise<TableauDocument> {
  const lowerName = fileName.toLowerCase();
  let fileFormat: TableauFileFormat = 'twb';
  if (lowerName.endsWith('.twbx')) fileFormat = 'twbx';
  else if (lowerName.endsWith('.tds')) fileFormat = 'tds';
  else if (lowerName.endsWith('.tdsx')) fileFormat = 'tdsx';
  else if (!lowerName.endsWith('.twb')) {
    throw new Error(`Unsupported file "${fileName}". Expected .twb, .twbx, .tds, or .tdsx.`);
  }

  let xmlText = '';
  let fileSizeBytes = 0;

  if (typeof content === 'string') {
    fileSizeBytes = content.length;
    if (fileFormat === 'twbx' || fileFormat === 'tdsx') {
      throw new Error('Packaged .twbx/.tdsx files must be passed as binary buffers.');
    }
    xmlText = content;
  } else {
    fileSizeBytes = content instanceof ArrayBuffer ? content.byteLength : content.byteLength;
    if (fileFormat === 'twbx' || fileFormat === 'tdsx') {
      const targetExts = fileFormat === 'twbx' ? ['.twb'] : ['.tds'];
      const unpacked = await extractXmlFromArchive(content, targetExts);
      xmlText = unpacked.xmlText;
    } else {
      xmlText = new TextDecoder('utf-8').decode(content);
    }
  }

  // Strip DOCTYPE / ENTITY declarations before XML parsing to prevent XXE
  const sanitizedXml = xmlText.replace(/<!DOCTYPE[\s\S]*?>/gi, '');

  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    allowBooleanAttributes: true,
    parseAttributeValue: false,
    trimValues: false,
    processEntities: true,
    cdataPropName: '#cdata',
  });

  const parsed = parser.parse(sanitizedXml) as Record<string, unknown>;
  const rootWorkbook = parsed['workbook'] as Record<string, unknown> | undefined;
  const rootDatasource = parsed['datasource'] as Record<string, unknown> | undefined;

  if (!rootWorkbook && !rootDatasource) {
    throw new Error(`"${fileName}" is not a valid Tableau XML workbook or data source.`);
  }

  const baseName = fileName.replace(/\.(twbx?|tdsx?)$/i, '');
  const workbookId = makeId('wb', fileName);
  const tableauVersion = String(
    rootWorkbook?.['@_version'] ?? rootDatasource?.['@_version'] ?? 'Unknown'
  );
  const sourcePlatform = String(
    rootWorkbook?.['@_source-platform'] ?? rootDatasource?.['@_source-platform'] ?? 'tableau'
  );

  const rawDsNodes: Record<string, unknown>[] = rootWorkbook
    ? asArray(
        (rootWorkbook['datasources'] as Record<string, unknown> | undefined)?.['datasource'] as
          | Record<string, unknown>
          | Record<string, unknown>[]
          | undefined
      )
    : rootDatasource
      ? [rootDatasource]
      : [];

  const datasources: TableauDataSource[] = [];
  const rawFields: TableauRawField[] = [];
  const calculatedFields: TableauCalculatedField[] = [];
  const parameters: TableauParameter[] = [];
  const customSqls: CustomSqlBlock[] = [];

  // Map internal column names per datasource so formulas referencing [Calculation_123] resolve to captions
  const dsColumnCaptionLookup = new Map<string, Map<string, string>>();
  const globalColumnCaptionLookup = new Map<string, string>();
  const paramCaptionLookup = new Map<string, string>();

  // First pass: extract Parameters datasource and regular datasources
  for (const dsNode of rawDsNodes) {
    const internalDsName = String(dsNode['@_name'] ?? '');
    const dsCaption = String(dsNode['@_caption'] ?? (internalDsName || baseName));
    const isParamsDs = internalDsName === 'Parameters';

    const columns = asArray(
      dsNode['column'] as Record<string, unknown> | Record<string, unknown>[] | undefined
    );

    if (isParamsDs) {
      for (const col of columns) {
        const internalName = ensureBrackets(String(col['@_name'] ?? ''));
        const caption = String(col['@_caption'] ?? cleanBrackets(internalName));
        if (!internalName) continue;

        paramCaptionLookup.set(internalName, caption);

        const calcChild = col['calculation'] as Record<string, unknown> | undefined;
        const currentValue = String(
          col['@_value'] ?? calcChild?.['@_formula'] ?? ''
        ).replace(/^"|"$/g, '');

        const membersContainer = col['members'] as Record<string, unknown> | undefined;
        const memberNodes = asArray(
          membersContainer?.['member'] as
            | Record<string, unknown>
            | Record<string, unknown>[]
            | undefined
        );
        const allowableValues: ParameterMember[] = memberNodes.map((m) => ({
          value: String(m['@_value'] ?? '').replace(/^"|"$/g, ''),
          alias: String(m['@_alias'] ?? ''),
        }));

        const rangeNode = col['range'] as Record<string, unknown> | undefined;
        const currentMemberMatch = allowableValues.find((m) => m.value === currentValue);

        parameters.push({
          id: makeId('param', workbookId, internalName),
          workbookId,
          workbookName: baseName,
          internalName,
          caption,
          datatype: String(col['@_datatype'] ?? 'string'),
          role: String(col['@_role'] ?? 'measure'),
          currentValue,
          currentAlias: String(col['@_alias'] ?? currentMemberMatch?.alias ?? ''),
          domainType: String(col['@_param-domain-type'] ?? 'all'),
          allowableValues,
          rangeMin: String(rangeNode?.['@_min'] ?? ''),
          rangeMax: String(rangeNode?.['@_max'] ?? ''),
          rangeStep: String(rangeNode?.['@_granularity'] ?? ''),
          displayFormat: String(col['@_default-format'] ?? ''),
          comment: extractDescriptionText(col),
          referencedByCalcs: [],
          usedInWorksheets: [],
          usedInDashboards: [],
          usageCount: 0,
          isUnused: true,
        });
      }
      continue;
    }

    // Regular Data Source
    const dsId = makeId('ds', workbookId, internalDsName || dsCaption);
    const connections = extractConnections(
      dsNode['connection'] as Record<string, unknown> | undefined,
      dsCaption
    );
    const { tables, customSqls: dsSqls } = extractRelationsAndSql(dsNode, baseName, dsCaption);
    customSqls.push(...dsSqls);

    const extractNode = dsNode['extract'] as Record<string, unknown> | undefined;
    const hasExtract = extractNode?.['@_enabled'] === 'true';
    const repoLoc = dsNode['repository-location'] as Record<string, unknown> | undefined;
    const isPublished =
      Boolean(repoLoc?.['@_id']) || connections.some((c) => c.isPublished);
    const publishedName = String(repoLoc?.['@_id'] ?? '');

    const folderMap = extractFolderMap(dsNode);
    const colLookup = new Map<string, string>();
    dsColumnCaptionLookup.set(internalDsName || dsCaption, colLookup);

    // Map metadata records (Tableau sometimes places remote-name/parent-name under <metadata-records>)
    const metaContainer = dsNode['metadata-records'] as Record<string, unknown> | undefined;
    const metaRecords = asArray(
      metaContainer?.['metadata-record'] as
        | Record<string, unknown>
        | Record<string, unknown>[]
        | undefined
    );
    const metaByLocalName = new Map<
      string,
      { remoteName: string; parentName: string; datatype: string; aggregation: string }
    >();

    for (const rec of metaRecords) {
      if (rec['@_class'] !== 'column') continue;
      const localName = ensureBrackets(String(rec['local-name'] ?? ''));
      if (!localName) continue;
      metaByLocalName.set(localName, {
        remoteName: String(rec['remote-name'] ?? ''),
        parentName: cleanBrackets(String(rec['parent-name'] ?? '')),
        datatype: String(rec['local-type'] ?? ''),
        aggregation: String(rec['aggregation'] ?? ''),
      });
    }

    let dsRawCount = 0;
    let dsCalcCount = 0;

    // Pre-populate caption lookup so formulas inside the same datasource resolve cleanly
    for (const col of columns) {
      const internalName = ensureBrackets(String(col['@_name'] ?? ''));
      if (!internalName) continue;
      const caption = String(col['@_caption'] ?? cleanBrackets(internalName));
      colLookup.set(internalName, caption);
      if (!globalColumnCaptionLookup.has(internalName)) {
        globalColumnCaptionLookup.set(internalName, caption);
      }
    }

    const seenColNames = new Set<string>();

    for (const col of columns) {
      const internalName = ensureBrackets(String(col['@_name'] ?? ''));
      if (!internalName || seenColNames.has(internalName)) continue;
      // Skip Tableau internal count/number-of-records helper artifacts unless calculated
      const calcNode = col['calculation'] as Record<string, unknown> | undefined;
      if (internalName === '[Number of Records]' && !calcNode) continue;

      seenColNames.add(internalName);
      const caption = String(col['@_caption'] ?? cleanBrackets(internalName));
      const meta = metaByLocalName.get(internalName);
      const datatype = String(col['@_datatype'] ?? meta?.datatype ?? 'string');
      const role = String(col['@_role'] ?? 'dimension');
      const semanticType = String(col['@_type'] ?? 'nominal');
      const hidden = col['@_hidden'] === 'true';
      const folder = folderMap.get(internalName) ?? '';
      const comment = extractDescriptionText(col);

      if (calcNode) {
        const formulaRaw = normalizeFormula(calcNode['@_formula']);
        const calcClass = String(calcNode['@_class'] ?? 'tableau');
        const lodInfo = detectLod(formulaRaw);
        const hasTableCalc = detectTableCalc(formulaRaw);
        const { fieldTokens, parameterTokens } = extractFormulaReferences(formulaRaw);

        // Replace internal calculation IDs (e.g. [Calculation_1234]) with captions for readable display
        let formulaReadable = formulaRaw;
        formulaReadable = formulaReadable.replace(
          /\[Parameters\]\.\[([^\]]+)\]/gi,
          (_m, pToken) => {
            const cap = paramCaptionLookup.get(`[${pToken}]`);
            return cap ? `[Parameters].[${cap}]` : `[Parameters].[${pToken}]`;
          }
        );
        formulaReadable = formulaReadable.replace(/\[([^\]]+)\]/g, (full, token) => {
          const bracketed = `[${token}]`;
          const cap = colLookup.get(bracketed) ?? globalColumnCaptionLookup.get(bracketed);
          if (cap && cap !== token) {
            return `[${cap}]`;
          }
          return full;
        });

        dsCalcCount += 1;
        calculatedFields.push({
          id: makeId('calc', workbookId, dsCaption, internalName),
          workbookId,
          workbookName: baseName,
          datasourceId: dsId,
          datasourceName: dsCaption,
          internalName,
          caption,
          datatype,
          role,
          semanticType,
          defaultAggregation: String(col['@_aggregation'] ?? meta?.aggregation ?? 'Default'),
          formulaRaw,
          formulaReadable,
          calculationClass: calcClass,
          hasLod: lodInfo.hasLod,
          lodType: lodInfo.lodType,
          hasTableCalc,
          hidden,
          folder,
          comment,
          referencedFields: fieldTokens.map((t) => colLookup.get(t) ?? cleanBrackets(t)),
          referencedParameters: parameterTokens.map(
            (p) => paramCaptionLookup.get(p) ?? cleanBrackets(p)
          ),
          usedInWorksheets: [],
          usedInDashboards: [],
          usageCount: 0,
          isUnused: true,
        });
      } else {
        dsRawCount += 1;
        rawFields.push({
          id: makeId('raw', workbookId, dsCaption, internalName),
          workbookId,
          workbookName: baseName,
          datasourceId: dsId,
          datasourceName: dsCaption,
          internalName,
          caption,
          datatype,
          role,
          semanticType,
          remoteName: meta?.remoteName ?? '',
          parentTable: meta?.parentName ?? (tables[0] || ''),
          hidden,
          aggregation: String(col['@_aggregation'] ?? meta?.aggregation ?? ''),
          folder,
          comment,
          usedInWorksheets: [],
          usedInCalculatedFields: [],
          usageCount: 0,
          isUnused: true,
        });
      }
    }

    // Add metadata-only columns not explicitly listed under <column>
    for (const [localName, meta] of metaByLocalName.entries()) {
      if (seenColNames.has(localName)) continue;
      if (localName.startsWith('[__tableau_internal')) continue;
      seenColNames.add(localName);
      dsRawCount += 1;
      const caption = cleanBrackets(localName);
      colLookup.set(localName, caption);
      rawFields.push({
        id: makeId('raw', workbookId, dsCaption, localName),
        workbookId,
        workbookName: baseName,
        datasourceId: dsId,
        datasourceName: dsCaption,
        internalName: localName,
        caption,
        datatype: meta.datatype || 'string',
        role: 'dimension',
        semanticType: 'nominal',
        remoteName: meta.remoteName,
        parentTable: meta.parentName || (tables[0] || ''),
        hidden: false,
        aggregation: meta.aggregation,
        folder: folderMap.get(localName) ?? '',
        comment: '',
        usedInWorksheets: [],
        usedInCalculatedFields: [],
        usageCount: 0,
        isUnused: true,
      });
    }

    datasources.push({
      id: dsId,
      workbookId,
      workbookName: baseName,
      internalName: internalDsName || dsCaption,
      caption: dsCaption,
      hasExtract,
      isPublished,
      publishedName,
      connections,
      tables,
      customSqls: dsSqls,
      rawFieldCount: dsRawCount,
      calculatedFieldCount: dsCalcCount,
    });
  }

  // Second pass: Parse Worksheets & Dashboards for usage mapping
  const worksheets: TableauWorksheet[] = [];
  const dashboards: TableauDashboard[] = [];

  const dsByInternalName = new Map(datasources.map((d) => [d.internalName, d]));

  if (rootWorkbook) {
    const wsNodes = asArray(
      (rootWorkbook['worksheets'] as Record<string, unknown> | undefined)?.['worksheet'] as
        | Record<string, unknown>
        | Record<string, unknown>[]
        | undefined
    );

    for (const wsNode of wsNodes) {
      const wsName = String(wsNode['@_name'] ?? 'Untitled Sheet');
      const title =
        extractDescriptionText(wsNode['layout-options'] as Record<string, unknown> | undefined) ||
        wsName;
      const tableNode = wsNode['table'] as Record<string, unknown> | undefined;
      const viewNode = tableNode?.['view'] as Record<string, unknown> | undefined;
      const depsNodes = asArray(
        viewNode?.['datasource-dependencies'] as
          | Record<string, unknown>
          | Record<string, unknown>[]
          | undefined
      );

      const datasourcesUsed = new Set<string>();
      const fieldsUsed = new Set<string>();
      const parametersUsed = new Set<string>();

      for (const dep of depsNodes) {
        const depDsName = String(dep['@_datasource'] ?? '');
        const resolvedDs = dsByInternalName.get(depDsName);
        if (depDsName === 'Parameters') {
          for (const col of asArray(
            dep['column'] as Record<string, unknown> | Record<string, unknown>[] | undefined
          )) {
            const pName = ensureBrackets(String(col['@_name'] ?? ''));
            if (pName) parametersUsed.add(pName);
          }
          for (const inst of asArray(
            dep['column-instance'] as
              | Record<string, unknown>
              | Record<string, unknown>[]
              | undefined
          )) {
            const pCol = ensureBrackets(String(inst['@_column'] ?? ''));
            if (pCol) parametersUsed.add(pCol);
          }
          continue;
        }

        if (resolvedDs) {
          datasourcesUsed.add(resolvedDs.caption);
        } else if (depDsName) {
          datasourcesUsed.add(depDsName);
        }

        for (const col of asArray(
          dep['column'] as Record<string, unknown> | Record<string, unknown>[] | undefined
        )) {
          const cName = ensureBrackets(String(col['@_name'] ?? ''));
          if (cName) fieldsUsed.add(`${depDsName}::${cName}`);
        }
        for (const inst of asArray(
          dep['column-instance'] as Record<string, unknown> | Record<string, unknown>[] | undefined
        )) {
          const cCol = ensureBrackets(String(inst['@_column'] ?? ''));
          if (cCol) fieldsUsed.add(`${depDsName}::${cCol}`);
        }
      }

      // Also scan filter/shelf/pane string references in case datasource-dependencies omits an inline reference
      const serializedView = JSON.stringify(viewNode ?? {});
      for (const param of parameters) {
        if (serializedView.includes(param.internalName)) {
          parametersUsed.add(param.internalName);
        }
      }

      worksheets.push({
        id: makeId('ws', workbookId, wsName),
        workbookId,
        workbookName: baseName,
        name: wsName,
        title,
        datasourcesUsed: Array.from(datasourcesUsed),
        fieldsUsed: Array.from(fieldsUsed),
        parametersUsed: Array.from(parametersUsed),
        dashboards: [],
      });
    }

    const dbNodes = asArray(
      (rootWorkbook['dashboards'] as Record<string, unknown> | undefined)?.['dashboard'] as
        | Record<string, unknown>
        | Record<string, unknown>[]
        | undefined
    );

    const wsByName = new Map(worksheets.map((w) => [w.name, w]));

    for (const dbNode of dbNodes) {
      const dbName = String(dbNode['@_name'] ?? 'Untitled Dashboard');
      const worksheetsUsed = new Set<string>();
      const parametersUsed = new Set<string>();

      const walkZones = (node: unknown) => {
        if (!node || typeof node !== 'object') return;
        const zoneObj = node as Record<string, unknown>;
        const zoneName = String(zoneObj['@_name'] ?? '');
        const zoneTypeV2 = String(zoneObj['@_type-v2'] ?? '');
        const paramRef = String(zoneObj['@_param'] ?? '');

        if (zoneName && wsByName.has(zoneName)) {
          worksheetsUsed.add(zoneName);
          const ws = wsByName.get(zoneName);
          if (ws && !ws.dashboards.includes(dbName)) {
            ws.dashboards.push(dbName);
          }
        }
        if (zoneTypeV2 === 'paramctrl' || paramRef.includes('[Parameters].')) {
          const match = /\[Parameters\]\.\[([^\]]+)\]/i.exec(paramRef);
          if (match) {
            parametersUsed.add(`[${match[1]}]`);
          }
        }

        const nestedZones = asArray(
          zoneObj['zone'] as Record<string, unknown> | Record<string, unknown>[] | undefined
        );
        for (const child of nestedZones) {
          walkZones(child);
        }
        if (zoneObj['zones']) {
          walkZones((zoneObj['zones'] as Record<string, unknown>)['zone']);
        }
      };

      walkZones(dbNode['zones']);

      dashboards.push({
        id: makeId('db', workbookId, dbName),
        workbookId,
        workbookName: baseName,
        name: dbName,
        title: dbName,
        worksheetsUsed: Array.from(worksheetsUsed),
        parametersUsed: Array.from(parametersUsed),
      });
    }
  }

  // Third pass: Resolve cross-usage counts & build directed Lineage Graph
  const lineageNodes: LineageNode[] = [];
  const lineageEdges: LineageEdge[] = [];
  const seenNodeIds = new Set<string>();
  const seenEdgeIds = new Set<string>();

  const addNode = (node: LineageNode) => {
    if (!seenNodeIds.has(node.id)) {
      seenNodeIds.add(node.id);
      lineageNodes.push(node);
    }
  };

  const addEdge = (
    sourceId: string,
    targetId: string,
    relationship: LineageEdge['relationship']
  ) => {
    const id = makeId('edge', workbookId, sourceId, targetId, relationship);
    if (!seenEdgeIds.has(id)) {
      seenEdgeIds.add(id);
      lineageEdges.push({
        id,
        workbookId,
        workbookName: baseName,
        sourceId,
        targetId,
        relationship,
      });
    }
  };

  // Connections & Custom SQL nodes
  for (const ds of datasources) {
    if (ds.connections.length > 0) {
      for (const conn of ds.connections) {
        addNode({
          id: conn.id,
          workbookId,
          workbookName: baseName,
          type: 'connection',
          label: conn.caption || conn.dbname || conn.connectionClass,
          sublabel: [conn.connectionClass, conn.server || conn.filename || ds.caption]
            .filter(Boolean)
            .join(' · '),
          metadata: {
            class: conn.connectionClass,
            server: conn.server,
            dbname: conn.dbname,
            schema: conn.schema,
            datasource: ds.caption,
          },
        });
      }
    } else {
      addNode({
        id: ds.id,
        workbookId,
        workbookName: baseName,
        type: 'connection',
        label: ds.caption,
        sublabel: ds.isPublished ? 'Published Data Source' : 'Workbook Data Source',
        metadata: { datasource: ds.caption },
      });
    }

    for (const sqlBlock of ds.customSqls) {
      addNode({
        id: sqlBlock.id,
        workbookId,
        workbookName: baseName,
        type: 'custom_sql',
        label: sqlBlock.name,
        sublabel: `${ds.caption} · Custom SQL`,
        metadata: {
          datasource: ds.caption,
          sqlPreview: sqlBlock.sql.slice(0, 220),
        },
      });
      const anchorConnId = ds.connections[0]?.id ?? ds.id;
      addEdge(anchorConnId, sqlBlock.id, 'contains');
    }
  }

  // Raw Fields -> Worksheets & Source Connections
  const rawByKey = new Map<string, TableauRawField>();
  const rawByCaption = new Map<string, TableauRawField[]>();

  for (const raw of rawFields) {
    const ds = datasources.find((d) => d.id === raw.datasourceId);
    const dsInternal = ds?.internalName ?? raw.datasourceName;
    rawByKey.set(`${dsInternal}::${raw.internalName}`, raw);

    const byCapList = rawByCaption.get(raw.caption) ?? [];
    byCapList.push(raw);
    rawByCaption.set(raw.caption, byCapList);

    addNode({
      id: raw.id,
      workbookId,
      workbookName: baseName,
      type: 'raw_field',
      label: raw.caption,
      sublabel: `${raw.datasourceName} · ${raw.datatype}`,
      metadata: {
        datasource: raw.datasourceName,
        datatype: raw.datatype,
        role: raw.role,
        table: raw.parentTable,
        remoteName: raw.remoteName,
      },
    });

    if (ds?.customSqls.length) {
      addEdge(ds.customSqls[0].id, raw.id, 'contains');
    } else if (ds?.connections.length) {
      addEdge(ds.connections[0].id, raw.id, 'contains');
    } else if (ds) {
      addEdge(ds.id, raw.id, 'contains');
    }
  }

  // Map worksheet usage onto Raw Fields, Calculated Fields, and Parameters
  const calcByKey = new Map<string, TableauCalculatedField>();
  const calcByCaption = new Map<string, TableauCalculatedField[]>();

  for (const calc of calculatedFields) {
    const ds = datasources.find((d) => d.id === calc.datasourceId);
    const dsInternal = ds?.internalName ?? calc.datasourceName;
    calcByKey.set(`${dsInternal}::${calc.internalName}`, calc);

    const list = calcByCaption.get(calc.caption) ?? [];
    list.push(calc);
    calcByCaption.set(calc.caption, list);

    addNode({
      id: calc.id,
      workbookId,
      workbookName: baseName,
      type: 'calculated_field',
      label: calc.caption,
      sublabel: `${calc.datasourceName} · ${calc.role}`,
      metadata: {
        datasource: calc.datasourceName,
        datatype: calc.datatype,
        role: calc.role,
        formula: calc.formulaReadable,
        hasLod: calc.hasLod,
        hasTableCalc: calc.hasTableCalc,
      },
    });
  }

  const paramByInternal = new Map(parameters.map((p) => [p.internalName, p]));
  const paramByCaption = new Map(parameters.map((p) => [p.caption, p]));

  for (const param of parameters) {
    addNode({
      id: param.id,
      workbookId,
      workbookName: baseName,
      type: 'parameter',
      label: param.caption,
      sublabel: `Parameter · ${param.datatype} (${param.domainType})`,
      metadata: {
        datatype: param.datatype,
        currentValue: param.currentValue,
        domainType: param.domainType,
      },
    });
  }

  // Connect Calc -> Upstream Raw Field / Upstream Calc / Parameter
  for (const calc of calculatedFields) {
    for (const refCap of calc.referencedFields) {
      const matchingRaw =
        rawByCaption.get(refCap)?.find((r) => r.datasourceId === calc.datasourceId) ??
        rawByCaption.get(refCap)?.[0];
      if (matchingRaw) {
        if (!matchingRaw.usedInCalculatedFields.includes(calc.caption)) {
          matchingRaw.usedInCalculatedFields.push(calc.caption);
        }
        addEdge(matchingRaw.id, calc.id, 'feeds_calc');
      }

      const matchingUpstreamCalc =
        calcByCaption
          .get(refCap)
          ?.find((c) => c.datasourceId === calc.datasourceId && c.id !== calc.id) ??
        calcByCaption.get(refCap)?.find((c) => c.id !== calc.id);
      if (matchingUpstreamCalc) {
        addEdge(matchingUpstreamCalc.id, calc.id, 'feeds_calc');
      }
    }

    for (const pCap of calc.referencedParameters) {
      const matchingParam = paramByCaption.get(pCap);
      if (matchingParam) {
        if (!matchingParam.referencedByCalcs.includes(calc.caption)) {
          matchingParam.referencedByCalcs.push(calc.caption);
        }
        addEdge(matchingParam.id, calc.id, 'parameter_input');
      }
    }
  }

  // Worksheets & Dashboards lineage + usage counts
  for (const ws of worksheets) {
    addNode({
      id: ws.id,
      workbookId,
      workbookName: baseName,
      type: 'worksheet',
      label: ws.name,
      sublabel: ws.datasourcesUsed.join(', ') || 'Worksheet',
      metadata: {
        datasources: ws.datasourcesUsed.join(', '),
        fieldCount: ws.fieldsUsed.length,
        dashboards: ws.dashboards.join(', '),
      },
    });

    for (const fieldKey of ws.fieldsUsed) {
      const matchedCalc = calcByKey.get(fieldKey);
      if (matchedCalc) {
        if (!matchedCalc.usedInWorksheets.includes(ws.name)) {
          matchedCalc.usedInWorksheets.push(ws.name);
        }
        for (const db of ws.dashboards) {
          if (!matchedCalc.usedInDashboards.includes(db)) {
            matchedCalc.usedInDashboards.push(db);
          }
        }
        addEdge(matchedCalc.id, ws.id, 'visualizes');
        continue;
      }

      const matchedRaw = rawByKey.get(fieldKey);
      if (matchedRaw) {
        if (!matchedRaw.usedInWorksheets.includes(ws.name)) {
          matchedRaw.usedInWorksheets.push(ws.name);
        }
        addEdge(matchedRaw.id, ws.id, 'visualizes');
      }
    }

    for (const pInternal of ws.parametersUsed) {
      const matchedParam = paramByInternal.get(pInternal);
      if (matchedParam) {
        if (!matchedParam.usedInWorksheets.includes(ws.name)) {
          matchedParam.usedInWorksheets.push(ws.name);
        }
        addEdge(matchedParam.id, ws.id, 'parameter_input');
      }
    }
  }

  for (const db of dashboards) {
    addNode({
      id: db.id,
      workbookId,
      workbookName: baseName,
      type: 'dashboard',
      label: db.name,
      sublabel: `${db.worksheetsUsed.length} worksheet${db.worksheetsUsed.length === 1 ? '' : 's'}`,
      metadata: {
        worksheets: db.worksheetsUsed.join(', '),
      },
    });

    for (const wsName of db.worksheetsUsed) {
      const ws = worksheets.find((w) => w.name === wsName);
      if (ws) {
        addEdge(ws.id, db.id, 'embeds');
      }
    }

    for (const pInternal of db.parametersUsed) {
      const param = paramByInternal.get(pInternal);
      if (param) {
        if (!param.usedInDashboards.includes(db.name)) {
          param.usedInDashboards.push(db.name);
        }
        addEdge(param.id, db.id, 'parameter_input');
      }
    }
  }

  // Finalize usage counts & unused flags (including indirect calc->calc->worksheet propagation)
  const calcDirectCount = new Map<string, number>();
  for (const calc of calculatedFields) {
    calcDirectCount.set(calc.id, calc.usedInWorksheets.length);
  }

  // Propagate downstream usage up to 4 hops so helper calcs used by used calcs aren't falsely flagged unused
  for (let pass = 0; pass < 4; pass += 1) {
    for (const calc of calculatedFields) {
      for (const refCap of calc.referencedFields) {
        const upstream = calcByCaption
          .get(refCap)
          ?.find((c) => c.datasourceId === calc.datasourceId && c.id !== calc.id);
        if (upstream && (calcDirectCount.get(calc.id) ?? 0) > 0) {
          calcDirectCount.set(
            upstream.id,
            Math.max(calcDirectCount.get(upstream.id) ?? 0, 1)
          );
        }
      }
    }
  }

  for (const calc of calculatedFields) {
    const propagated = calcDirectCount.get(calc.id) ?? 0;
    calc.usageCount = calc.usedInWorksheets.length;
    calc.isUnused = propagated === 0 && worksheets.length > 0;
  }

  for (const raw of rawFields) {
    raw.usageCount = raw.usedInWorksheets.length + raw.usedInCalculatedFields.length;
    raw.isUnused = raw.usageCount === 0 && worksheets.length > 0;
  }

  for (const param of parameters) {
    param.usageCount =
      param.usedInWorksheets.length +
      param.usedInDashboards.length +
      param.referencedByCalcs.length;
    param.isUnused = param.usageCount === 0 && worksheets.length > 0;
  }

  return {
    id: workbookId,
    fileName,
    fileFormat,
    workbookName: baseName,
    tableauVersion,
    sourcePlatform,
    parsedAt: new Date().toISOString(),
    fileSizeBytes,
    datasources,
    rawFields,
    calculatedFields,
    parameters,
    worksheets,
    dashboards,
    customSqls,
    lineageNodes,
    lineageEdges,
  };
}

/**
 * Merges one or more parsed `TableauDocument` records into a single consolidated portfolio bundle.
 */
export function buildConsolidatedBundle(
  documents: TableauDocument[],
  generatedBy = 'Tableau Documenter'
): ConsolidatedReportBundle {
  const uniqueConnections = new Set<string>();
  let totalDataSources = 0;
  let totalCustomSqls = 0;
  let totalRawFields = 0;
  let totalCalculatedFields = 0;
  let unusedCalculatedFields = 0;
  let totalParameters = 0;
  let unusedParameters = 0;
  let totalWorksheets = 0;
  let totalDashboards = 0;
  let totalLineageEdges = 0;

  for (const doc of documents) {
    totalDataSources += doc.datasources.length;
    for (const ds of doc.datasources) {
      for (const c of ds.connections) {
        uniqueConnections.add(`${doc.id}::${c.id}`);
      }
    }
    totalCustomSqls += doc.customSqls.length;
    totalRawFields += doc.rawFields.length;
    totalCalculatedFields += doc.calculatedFields.length;
    unusedCalculatedFields += doc.calculatedFields.filter((c) => c.isUnused).length;
    totalParameters += doc.parameters.length;
    unusedParameters += doc.parameters.filter((p) => p.isUnused).length;
    totalWorksheets += doc.worksheets.length;
    totalDashboards += doc.dashboards.length;
    totalLineageEdges += doc.lineageEdges.length;
  }

  return {
    schemaVersion: '1.0',
    generatedAt: new Date().toISOString(),
    generatedBy,
    summary: {
      totalFiles: documents.length,
      totalDataSources,
      totalConnections: uniqueConnections.size,
      totalCustomSqls,
      totalRawFields,
      totalCalculatedFields,
      unusedCalculatedFields,
      totalParameters,
      unusedParameters,
      totalWorksheets,
      totalDashboards,
      totalLineageEdges,
    },
    documents,
  };
}
