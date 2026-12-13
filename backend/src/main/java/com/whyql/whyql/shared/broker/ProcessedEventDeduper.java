package com.whyql.whyql.shared.broker;

import java.util.Iterator;
import java.util.LinkedHashSet;

/**
 * Bounded in-memory dedupe for at-least-once delivery. Events are keyed by
 * {@code (topic, offset)}; the oldest key is evicted when the window is full.
 *
 * <p>This protects a running worker from re-processing a redelivered batch
 * after a lost ack. It is intentionally not durable: stage handlers also skip
 * jobs that have already moved past their expected status, which covers
 * duplicates across restarts.</p>
 */
public final class ProcessedEventDeduper {

  private final int maxEntries;
  private final LinkedHashSet<String> seen = new LinkedHashSet<>();

  public ProcessedEventDeduper(int maxEntries) {
    if (maxEntries <= 0) {
      throw new IllegalArgumentException("maxEntries must be positive");
    }
    this.maxEntries = maxEntries;
  }

  public synchronized boolean isProcessed(String topic, long offset) {
    return seen.contains(topic + ":" + offset);
  }

  /** Records successful processing; call this only after the handler returns. */
  public synchronized void markProcessed(String topic, long offset) {
    seen.add(topic + ":" + offset);
    while (seen.size() > maxEntries) {
      Iterator<String> oldest = seen.iterator();
      oldest.next();
      oldest.remove();
    }
  }

  /** Returns true exactly once per {@code (topic, offset)} inside the window. */
  public synchronized boolean firstProcessing(String topic, long offset) {
    if (isProcessed(topic, offset)) {
      return false;
    }
    markProcessed(topic, offset);
    return true;
  }
}
