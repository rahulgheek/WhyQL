package com.whyql.whyql.auth.store;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Logical-to-physical Redis key mapping.
 *
 * <p>When Cacheify mode is off (development default) keys pass through
 * unchanged: {@code whyql:otp:…} is stored as {@code whyql:otp:…} in the
 * compose Redis.</p>
 *
 * <p>When Cacheify mode is enabled, the app uses the Cacheify RESP gateway
 * (Redis protocol, AUTH password == an {@code rk_} API key). The gateway
 * enforces namespace ownership: every key this app touches must live under
 * {@code rh:<namespace>:*}. This bean wraps the existing logical prefixes so
 * {@code whyql:otp:a@b} physically lands at {@code rh:<ns>:whyql:otp:a@b} —
 * store code keeps writing its logical names, the mapping stays in one
 * place, and flipping the flag back restores the compose layout.</p>
 *
 * <p>Connection itself comes through normal Boot properties
 * (SPRING_DATA_REDIS_HOST/PORT — gateway host:port — and
 * SPRING_DATA_REDIS_PASSWORD = the rk_ key, database 0 always).</p>
 */
@Component
public class RedisKeySpace {

  private final boolean cacheify;
  private final String namespace;

  public RedisKeySpace(
      @Value("${cacheify.enabled:false}") boolean cacheify,
      @Value("${cacheify.namespace:whyql}") String namespace) {
    this.cacheify = cacheify;
    // A colon would still address valid keys but muddies the rh:…:whyql:…
    // layering; fall back to the default instead of guessing.
    String sanitized = namespace == null ? "" : namespace.trim();
    this.namespace = sanitized.isEmpty() || sanitized.contains(":") ? "whyql" : sanitized;
  }

  /** True when keys are physically mapped into a Cacheify tenant namespace. */
  public boolean isCacheify() {
    return cacheify;
  }

  /**
   * Maps a logical WhyQL key (e.g. {@code whyql:refresh:abc}) to its physical
   * name (identity when Cacheify mode is off).
   */
  public String key(String logicalKey) {
    return cacheify ? "rh:" + namespace + ":" + logicalKey : logicalKey;
  }
}
