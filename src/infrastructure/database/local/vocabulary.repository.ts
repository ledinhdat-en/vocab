import { db, type LexiFlowDatabase } from './db';
import type { VocabularyItem, VocabularySource } from '@/core/domain/vocabulary';
import type { VocabularySet, VocabularySetItem } from '@/core/domain/collection';

export class VocabularyRepository {
  constructor(private readonly database: LexiFlowDatabase = db) {}

  async getAllItems(includeDeleted = false): Promise<VocabularyItem[]> {
    const all = await this.database.vocabulary_items.toArray();
    return includeDeleted ? all : all.filter((i) => !i.deleted_at);
  }

  async getItemById(id: string): Promise<VocabularyItem | undefined> {
    return this.database.vocabulary_items.get(id);
  }

  async findByNormalizedTerm(normalizedTerm: string): Promise<VocabularyItem[]> {
    const matches = await this.database.vocabulary_items
      .where('normalized_term')
      .equals(normalizedTerm)
      .toArray();
    return matches.filter((i) => !i.deleted_at);
  }

  async putItem(item: VocabularyItem): Promise<void> {
    await this.database.vocabulary_items.put(item);
  }

  async putItems(items: VocabularyItem[]): Promise<void> {
    if (!items.length) return;
    await this.database.vocabulary_items.bulkPut(items);
  }

  async softDeleteItem(id: string): Promise<VocabularyItem | null> {
    const existing = await this.database.vocabulary_items.get(id);
    if (!existing) return null;
    const now = new Date().toISOString();
    const updated: VocabularyItem = {
      ...existing,
      revision: (existing.revision || 1) + 1,
      updated_at: now,
      deleted_at: now,
    };
    await this.database.vocabulary_items.put(updated);
    return updated;
  }

  async getAllSets(includeDeleted = false): Promise<VocabularySet[]> {
    const all = await this.database.vocabulary_sets.toArray();
    return includeDeleted ? all : all.filter((s) => !s.deleted_at);
  }

  async putSet(set: VocabularySet): Promise<void> {
    await this.database.vocabulary_sets.put(set);
  }

  async putSets(sets: VocabularySet[]): Promise<void> {
    if (!sets.length) return;
    await this.database.vocabulary_sets.bulkPut(sets);
  }

  async softDeleteSet(setId: string): Promise<VocabularySet | null> {
    const existing = await this.database.vocabulary_sets.get(setId);
    if (!existing) return null;
    const now = new Date().toISOString();
    const updated: VocabularySet = {
      ...existing,
      updated_at: now,
      deleted_at: now,
    };
    await this.database.vocabulary_sets.put(updated);
    return updated;
  }

  async getAllSetLinks(): Promise<VocabularySetItem[]> {
    return this.database.vocabulary_set_items.toArray();
  }

  async getLinksForSet(setId: string): Promise<VocabularySetItem[]> {
    return this.database.vocabulary_set_items.where('set_id').equals(setId).toArray();
  }

  async getLinksForItem(itemId: string): Promise<VocabularySetItem[]> {
    return this.database.vocabulary_set_items.where('item_id').equals(itemId).toArray();
  }

  async addItemToSet(setId: string, itemId: string, position?: number): Promise<VocabularySetItem> {
    const existingLinks = await this.getLinksForSet(setId);
    const link: VocabularySetItem = {
      set_id: setId,
      item_id: itemId,
      position: position ?? existingLinks.length,
      added_at: new Date().toISOString(),
    };
    await this.database.vocabulary_set_items.put(link);
    return link;
  }

  async removeItemFromSet(setId: string, itemId: string): Promise<void> {
    await this.database.vocabulary_set_items.delete([setId, itemId]);
  }

  async putSetLinks(links: VocabularySetItem[]): Promise<void> {
    if (!links.length) return;
    await this.database.vocabulary_set_items.bulkPut(links);
  }

  async putSource(source: VocabularySource): Promise<void> {
    await this.database.sources.put(source);
  }

  async getAllSources(): Promise<VocabularySource[]> {
    return this.database.sources.toArray();
  }
}
