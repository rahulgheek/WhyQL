package com.whyql.whyql.auth;

import static org.assertj.core.api.Assertions.assertThat;

import com.whyql.whyql.auth.store.RedisKeySpace;
import org.junit.jupiter.api.Test;

/**
 * Contract of the logical-to-physical Redis key mapping:
 * default mode is identity (compose Redis layout unchanged); Cacheify mode
 * wraps every logical key in the gateway's required {@code rh:<namespace>:*}
 * ownership prefix.
 */
class RedisKeySpaceTest {

  @Test
  void defaultModePassesKeysThroughUnchanged() {
    RedisKeySpace space = new RedisKeySpace(false, "whyql");
    assertThat(space.isCacheify()).isFalse();
    assertThat(space.key("whyql:otp:a@b.example")).isEqualTo("whyql:otp:a@b.example");
    assertThat(space.key("whyql:refresh:abc")).isEqualTo("whyql:refresh:abc");
  }

  @Test
  void cacheifyModeNamespacesEveryLogicalKey() {
    RedisKeySpace space = new RedisKeySpace(true, "prod");
    assertThat(space.isCacheify()).isTrue();
    assertThat(space.key("whyql:otp:a@b.example")).isEqualTo("rh:prod:whyql:otp:a@b.example");
    assertThat(space.key("whyql:refresh:abc")).isEqualTo("rh:prod:whyql:refresh:abc");
  }

  @Test
  void blankOrColonizedNamespaceFallsBackToDefault() {
    RedisKeySpace blank = new RedisKeySpace(true, "  ");
    RedisKeySpace colonized = new RedisKeySpace(true, "bad:name");
    assertThat(blank.key("whyql:otp:x")).isEqualTo("rh:whyql:whyql:otp:x");
    assertThat(colonized.key("whyql:otp:x")).isEqualTo("rh:whyql:whyql:otp:x");
  }
}
