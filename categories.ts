/**
 * Side-effect-free parsing of the managed-category configuration. Reads no
 * environment variables and never exits the process, so it can be unit tested
 * directly (see categories.test.ts). The env-driven singleton that consumes
 * this lives in config.ts.
 */

/**
 * Configuration for a managed category.
 */
export interface CategoryConfig {
  id: string;
  name: string;
}

/**
 * Parse the category configuration. Pairs each category ID with a display
 * label, falling back to "Voice 1", "Voice 2", and so on when labels are missing or
 * their count does not match the IDs.
 *
 * `onWarn` lets the caller surface mismatches.
 */
export function parseCategories(
  idsRaw: string | undefined,
  namesRaw: string | undefined,
  onWarn: (message: string) => void = () => {},
): Map<string, CategoryConfig> {
  const categoryIds =
    idsRaw
      ?.split(',')
      .map((id) => id.trim())
      .filter(Boolean) ?? [];
  const categoryNames =
    namesRaw
      ?.split(',')
      .map((name) => name.trim())
      .filter(Boolean) ?? [];

  const categories = new Map<string, CategoryConfig>();
  if (categoryIds.length === 0) {
    return categories;
  }

  // If names are missing or their count doesn't match, fall back to defaults.
  let names = categoryNames;
  if (names.length !== categoryIds.length) {
    if (names.length > 0) {
      onWarn(
        `Category names count (${names.length}) doesn't match category IDs count (${categoryIds.length}). Using defaults.`,
      );
    }
    names = categoryIds.map((_, index) => `Voice ${index + 1}`);
  }

  categoryIds.forEach((id, index) => {
    categories.set(id, { id, name: names[index] ?? `Voice ${index + 1}` });
  });

  return categories;
}
