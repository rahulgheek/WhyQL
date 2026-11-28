package com.whyql.whyql.auth.store;

import java.time.Duration;
import java.util.Map;
import java.util.Optional;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Repository;
import org.springframework.web.client.RestTemplate;

/**
 * Same {@link OtpStore} interface, Cacheify over HTTP instead of the Redis protocol.
 * Selected with {@code cacheify.transport=http}; the default transport is the
 * Redis stores, and the service layer never learns the difference.
 *
 * <p>storeOtpHash  -> PUT    /api/data/{dbId}/strings/{key}  (expiresInMs)</p>
 * <p>getOtpHash    -> GET    /api/data/{dbId}/keys/{key}     (value + ttlMs)</p>
 * <p>deleteOtpHash -> DELETE /api/data/{dbId}/keys/{key}</p>
 *
 * <p>Key material: the API key is database-wide for its scope, sourced from the
 * environment (never logged, never shipped to clients). Per-database isolation
 * means no rh:&lt;namespace&gt;: prefix is needed on the HTTP plane — the logical
 * name is shared with {@link RedisOtpStore} so both transports land in the same
 * shape.</p>
 */
@Repository
@ConditionalOnProperty(name = "cacheify.transport", havingValue = "http")
public class HttpOtpStore implements OtpStore {

  private static final Duration TTL = Duration.ofMinutes(5); // expiresIn 300000 ms
  private static final String PREFIX = "whyql:otp:";

  private final CacheifyHttpSupport cacheify;

  public HttpOtpStore(RestTemplate cacheifyRestTemplate,
                      @Value("${cacheify.base-url}") String baseUrl,
                      @Value("${cacheify.database-id}") String dbId,
                      @Value("${cacheify.api-key}") String apiKey) {
    this.cacheify = new CacheifyHttpSupport(cacheifyRestTemplate, baseUrl, dbId, apiKey);
  }

  @Override
  public void storeOtpHash(String email, String otpHash) {
    cacheify.putString(key(email), otpHash, TTL);
  }

  @Override
  public Optional<String> getOtpHash(String email) {
    return cacheify.keyDetail(key(email)).map(k -> (String) k.get("value"));
  }

  @Override
  public void deleteOtpHash(String email) {
    cacheify.deleteKey(key(email));
  }

  private static String key(String email) {
    return PREFIX + email.toLowerCase();
  }
}
