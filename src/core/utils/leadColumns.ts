const CORE_LEAD_COLUMN_KEYS = new Set([
  'email',
  'mail',
  'correo',
  'correoelectronico',
  'firstname',
  'nombre',
  'primernombre',
  'lastname',
  'apellido',
  'company',
  'companyname',
  'empresa',
  'compania',
  'organizacion',
  'country',
  'countrycode',
  'pais',
]);

/**
 * Normalizes a spreadsheet/CSV column header to detect whether it duplicates
 * a standard core lead column already displayed by tables.
 */
export function normalizeLeadColumnKey(key: string): string {
  return key
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
}

/**
 * Returns true if `key` mirrors one of the built-in contact table fields
 * (Email, First Name, Last Name, Company, Country).
 */
export function isCoreLeadColumnKey(key: string): boolean {
  return CORE_LEAD_COLUMN_KEYS.has(normalizeLeadColumnKey(key));
}

/**
 * Filters out customVariables keys that duplicate core table columns,
 * without altering the underlying customVariables stored for template rendering.
 */
export function filterNonCoreCustomColumns(keys: string[]): string[] {
  return keys.filter((key) => !isCoreLeadColumnKey(key));
}
