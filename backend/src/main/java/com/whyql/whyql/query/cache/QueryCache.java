package com.whyql.whyql.query.cache;

import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;

import org.springframework.stereotype.Component;

/**
 * In-memory cache for question-to-query results, keyed by the normalized question
 * plus the schema version. Entries expire after 1 hour.
 */
@Component
public class QueryCache {

  /** Hard cap so unique questions cannot grow the map without bound. */
  private static final int MAX_ENTRIES = 10_000;

  private final ConcurrentHashMap<String, CacheEntry> cache = new ConcurrentHashMap<>();

  public record CacheEntry(com.whyql.whyql.datasource.domain.QueryPlan plan, long expiryMs) {}

  public com.whyql.whyql.datasource.domain.QueryPlan get(String key) {
    CacheEntry entry = cache.get(key);
    if (entry == null) {
      return null;
    }
    if (System.currentTimeMillis() > entry.expiryMs()) {
      cache.remove(key);
      return null;
    }
    return entry.plan();
  }

  public void put(String key, com.whyql.whyql.datasource.domain.QueryPlan plan, long ttlMinutes) {
    evictIfNeeded();
    cache.put(key, new CacheEntry(plan,
        System.currentTimeMillis() + TimeUnit.MINUTES.toMillis(ttlMinutes)));
  }

  /**
   * Expired entries are normally removed on read, but a key that is never read
   * again would otherwise stay forever. Purge them when the cache is full and,
   * if all entries are still fresh, drop enough entries to make room.
   */
  private void evictIfNeeded() {
    if (cache.size() < MAX_ENTRIES) {
      return;
    }
    long now = System.currentTimeMillis();
    cache.entrySet().removeIf(entry -> now > entry.getValue().expiryMs());
    int excess = cache.size() - MAX_ENTRIES + 1;
    if (excess > 0) {
      cache.keySet().stream().limit(excess).forEach(cache::remove);
    }
  }

  public void invalidate(String key) {
    cache.remove(key);
  }

  /** Normalize a question for cache key purposes: lowercase, trim, collapse whitespace. */
  public static String normalizeQuestion(String question) {
    return question == null ? "" : question.trim().toLowerCase().replaceAll("\\s+", " ");
  }
}
