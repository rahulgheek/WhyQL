package com.whyql.whyql.shared.broker;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class ProcessedEventDeduperTest {

  @Test
  void sameTopicAndOffsetIsOnlyProcessedOnce() {
    ProcessedEventDeduper deduper = new ProcessedEventDeduper(10);

    assertFalse(deduper.isProcessed("whyql.query.requested", 4));
    deduper.markProcessed("whyql.query.requested", 4);
    assertTrue(deduper.isProcessed("whyql.query.requested", 4));
    assertFalse(deduper.isProcessed("whyql.query.generated", 4));
    assertFalse(deduper.isProcessed("whyql.query.requested", 5));
  }

  @Test
  void firstProcessingMarksOnlyOnce() {
    ProcessedEventDeduper deduper = new ProcessedEventDeduper(10);

    assertTrue(deduper.firstProcessing("topic", 0));
    assertFalse(deduper.firstProcessing("topic", 0));
    assertTrue(deduper.firstProcessing("topic", 1));
  }

  @Test
  void evictsTheOldestEntryWhenFull() {
    ProcessedEventDeduper deduper = new ProcessedEventDeduper(2);

    deduper.markProcessed("topic", 0);
    deduper.markProcessed("topic", 1);
    deduper.markProcessed("topic", 2);

    assertFalse(deduper.isProcessed("topic", 0));
    assertTrue(deduper.isProcessed("topic", 1));
    assertTrue(deduper.isProcessed("topic", 2));
  }
}
