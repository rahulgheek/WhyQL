package com.whyql.whyql.auth.store;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.Base64;
import java.util.List;
import java.util.Optional;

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
 * <p>consume -> POST /api/data/{dbId}/command {"GETDEL",[key]} (atomic read+delete)</p>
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
    // GETDEL = atomic read-and-delete, one round trip, nil when absent.
    Object result = cacheify.command("GETDEL", List.of(key(plainToken)));
    return Optional.ofNullable(result == null ? null : String.valueOf(result));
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
