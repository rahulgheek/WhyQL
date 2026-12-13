package com.whyql.whyql.shared.broker;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class BrokerPropertiesTest {

  private BrokerProperties properties(String apiKey) {
    return new BrokerProperties(true, "https://broker.example/", apiKey,
        ".whyql.", ".workers.", "GROUP", "", 0, 0, -1, 0, -1, 0);
  }

  @Test
  void namespacesTopicsAndGroups() {
    BrokerProperties properties = properties("secret");

    assertEquals("whyql.query.requested",
        properties.topic("query.requested"));
    assertEquals("workers-query-requested",
        properties.group("query-requested"));
    assertEquals("https://broker.example", properties.url());
    assertEquals("group", properties.consumerMode());
  }

  @Test
  void appliesSafeDefaults() {
    BrokerProperties properties = properties("secret");

    assertEquals(300_000, properties.ackTimeoutMs());
    assertEquals(10, properties.pollMaxEvents());
    assertEquals(500, properties.pollIntervalMs());
    assertEquals(10_000, properties.requestTimeoutMs());
    assertEquals(5, properties.maxRetries());
    assertEquals(250, properties.retryBaseDelayMs());
  }

  @Test
  void toStringNeverExposesTheApiKey() {
    String rendered = properties("eb_live_super_secret").toString();

    assertFalse(rendered.contains("eb_live_super_secret"));
    assertTrue(rendered.contains("<redacted>"));
  }
}
