import { type CategoryConfig, parseCategories } from './categories';
import { logger } from './logger';

export type { CategoryConfig };

/**
 * Read an integer environment variable, falling back to a default when unset or
 * not a valid number.
 */
function intFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

/**
 * Load managed categories from the environment, applying the legacy
 * single-category fallback. Exits the process if nothing is configured.
 */
function loadManagedCategories(): Map<string, CategoryConfig> {
  let ids = process.env.MANAGED_CATEGORIES;
  let names = process.env.CATEGORY_NAMES;

  // Legacy single-category format.
  if (!ids?.trim() && process.env.MANAGED_CATEGORY_ID) {
    ids = process.env.MANAGED_CATEGORY_ID;
    names = process.env.CATEGORY_NAME || 'Voice';
  }

  const categories = parseCategories(ids, names, (msg) => logger.warn(msg));

  if (categories.size === 0) {
    logger.error(
      'No categories configured. Set MANAGED_CATEGORIES (and optionally CATEGORY_NAMES) in environment variables',
    );
    process.exit(1);
  }

  logger.info(
    `Loaded ${categories.size} managed categories: ${Array.from(categories.values())
      .map((c) => `${c.name} (${c.id})`)
      .join(', ')}`,
  );

  return categories;
}

/**
 * Global managed categories configuration.
 */
export const managedCategories = loadManagedCategories();

/**
 * Runtime tunables for channel scaling and naming, read once at startup.
 */
export const channelSettings = {
  minTotalChannels: intFromEnv('MIN_TOTAL_CHANNELS', 3),
  bufferChannels: intFromEnv('BUFFER_CHANNELS', 1),
  nameTemplate: process.env.CHANNEL_NAME_TEMPLATE || '{category} {number}',
};

/**
 * Check if a category ID is managed by this bot.
 */
export function isManagedCategory(categoryId: string | null): boolean {
  return categoryId !== null && managedCategories.has(categoryId);
}

/**
 * Get category configuration by ID.
 */
export function getCategoryConfig(categoryId: string): CategoryConfig | undefined {
  return managedCategories.get(categoryId);
}

/**
 * Get all managed category IDs.
 */
export function getManagedCategoryIds(): string[] {
  return Array.from(managedCategories.keys());
}
