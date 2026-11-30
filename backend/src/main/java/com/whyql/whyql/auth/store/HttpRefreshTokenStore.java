package com.whyql.whyql.auth.store;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.Base64;
import java.util.List;
import java.util.Optional;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Repository;
import org.springframework.web.client.RestTemplate;

/**
 * {@link RefreshTokenStore} over the Cacheify HTTP data plane. Selected with
 * {@code cacheify.transport=http}; {@link RedisRefreshTokenStore} is the default
 * transport and the service layer never learns the difference.
 *
 * <p>create  -> PUT  /api/data/{dbId}/strings/{sha}  (userId value, 30d TTL in ms)</p>
 * <p>consume -> GET then DEL via /api/data/{dbId}/command (Cacheify's
 *              command set does not include GETDEL)</p>
 * <p>revoke  -> DELETE /api/data/{dbId}/keys/{sha}</p>
 *
 * <p>No {@link RedisKeySpace} mapping on this plane: Cacheify isolates per
 * database, so the logical keys keep their compose-shaped names.</p>
 */
@Repository
@ConditionalOnProperty(name = "cacheify.transport", havingValue = "http")
public class HttpRefreshTokenStore implements RefreshTokenStore {

  private static final String KEY_PREFIX = "whyql:refresh:";
  /** 30 days in milliseconds for the HTTP string plane (expiresInMs). */
  private static final Duration TTL = Duration.ofDays(30);

  private final CacheifyHttpSupport cacheify;
  private final java.util.function.Supplier<String> tokenSupplier;

  // Two constructors exist (the second is a test hook), so Spring cannot infer
  // the injection point. Without @Autowired it falls back to a no-arg
  // constructor and fails with "No default constructor found".
  @Autowired
  public HttpRefreshTokenStore(RestTemplate cacheifyRestTemplate,
                               @Value("${cacheify.base-url}") String baseUrl,
                               @Value("${cacheify.database-id}") String dbId,
                               @Value("${cacheify.api-key}") String apiKey) {
    this(cacheifyRestTemplate, baseUrl, dbId, apiKey, RefreshTokenStore::newOpaqueToken);
  }

  /** Test hook: inject a deterministic token source. */
  public HttpRefreshTokenStore(RestTemplate cacheifyRestTemplate, String baseUrl, String dbId,
                               String apiKey, java.util.function.Supplier<String> tokenSupplier) {
    this.cacheify = new CacheifyHttpSupport(cacheifyRestTemplate, baseUrl, dbId, apiKey);
    this.tokenSupplier = tokenSupplier;
  }

  @Override
  public String create(String userId) {
    String token = tokenSupplier.get();
    cacheify.putString(key(token), userId, TTL);
    return token;
  }

  @Override
  public Optional<String> consume(String plainToken) {
    String key = key(plainToken);
    Object value = cacheify.command("GET", List.of(key));
    if (value == null) {
      return Optional.empty();
    }
    // GETDEL is not in Cacheify's supported command set. GET then DEL is two
    // round trips, so two refreshes can read the same value; only the caller
    // whose DEL actually removed the key may consume it.
    Long deleted = numberOf(cacheify.command("DEL", List.of(key)));
    return deleted != null && deleted == 1L
        ? Optional.of(String.valueOf(value))
        : Optional.empty();
  }

  private static Long numberOf(Object result) {
    if (result instanceof Number n) {
      return n.longValue();
    }
    if (result == null) {
      return 0L;
    }
    try {
      return Long.parseLong(String.valueOf(result));
    } catch (NumberFormatException e) {
      return 0L;
    }
  }

  @Override
  public void revoke(String plainToken) {
    cacheify.deleteKey(key(plainToken));
  }

  private static String key(String plainToken) {
    return KEY_PREFIX + sha256(plainToken);
  }

  private static String sha256(String input) {
    try {
      MessageDigest digest = MessageDigest.getInstance("SHA-256");
      byte[] hash = digest.digest(input.getBytes(java.nio.charset.StandardCharsets.UTF_8));
      return Base64.getUrlEncoder().withoutPadding().encodeToString(hash);
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException("SHA-256 unavailable", e);
    }
  }
}
