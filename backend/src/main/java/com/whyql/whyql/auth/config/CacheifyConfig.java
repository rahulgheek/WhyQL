package com.whyql.whyql.auth.config;

import java.time.Duration;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.RestTemplate;

/**
 * Cacheify HTTP-plane plumbing, created only when the Cacheify transport is
 * {@code http} ({@code cacheify.transport=http}, env {@code CACHEIFY_TRANSPORT=http}).
 * The Redis-protocol path needs none of this — it lives entirely in Boot's
 * spring.data.redis configuration.
 */
@Configuration
@ConditionalOnProperty(name = "cacheify.transport", havingValue = "http")
public class CacheifyConfig {

  @Bean
  RestTemplate cacheifyRestTemplate() {
    var factory = new SimpleClientHttpRequestFactory();
    factory.setConnectTimeout(Duration.ofSeconds(5));
    factory.setReadTimeout(Duration.ofSeconds(10));
    return new RestTemplate(factory);
  }
}
