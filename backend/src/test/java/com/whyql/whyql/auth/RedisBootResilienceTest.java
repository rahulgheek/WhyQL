package com.whyql.whyql.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.assertThatCode;

import org.junit.jupiter.api.Test;
import org.springframework.boot.data.redis.autoconfigure.DataRedisAutoConfiguration;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.redis.RedisConnectionFailureException;

import com.whyql.whyql.auth.store.RedisKeySpace;
import com.whyql.whyql.auth.store.RedisOtpStore;

/**
 * Pin the "don't use redis in docker" contract: the Spring context must BOOT
 * with no Redis reachable (Cacheify is a remote platform, and compose no
 * longer ships a local redis service). Redis only enters play when the first
 * Redis-transport store operation runs; absent Redis then fails THAT request
 * with a clean connection failure instead of killing the whole application.
 */
class RedisBootResilienceTest {

  @Configuration(proxyBeanMethods = false)
  static class AuthStores {
    @Bean
    RedisKeySpace keySpace() {
      return new RedisKeySpace(false, "whyql");
    }
  }

  private ApplicationContextRunner withDefaultRedisTarget() {
    return new ApplicationContextRunner()
        .withPropertyValues("spring.data.redis.port=6379")
        .withUserConfiguration(DataRedisAutoConfiguration.class, AuthStores.class)
        .withBean(RedisOtpStore.class);
  }

  @Test
  void contextBootsWithoutAnyRedisRunning() {
    withDefaultRedisTarget().run(ctx ->
        assertThat(ctx.getStartupFailure()).as(() -> String.valueOf(ctx.getStartupFailure()))
            .isNull());
  }

  @Test
  void firstRedisUseFailsCleanlyAtRequestTime() {
    withDefaultRedisTarget().run(ctx -> {
      assertThat(ctx.getStartupFailure()).as("boot must not depend on Redis").isNull();
      RedisOtpStore store = ctx.getBean(RedisOtpStore.class);
      assertThatThrownBy(() -> store.getOtpHash("probe@whyql.dev"))
          .isInstanceOf(RedisConnectionFailureException.class)
          .hasMessageContaining("Unable to connect to Redis");
    });
  }

  @Test
  void factoryLifecycleClosesCleanly() {
    // context (and the eager-start factory) must shut down without re-raising
    assertThatCode(() -> withDefaultRedisTarget().run(ctx -> { })).doesNotThrowAnyException();
  }
}
