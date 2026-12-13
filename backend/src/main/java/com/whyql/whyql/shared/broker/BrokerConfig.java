package com.whyql.whyql.shared.broker;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import tools.jackson.databind.ObjectMapper;

/** Wires the broker client only when the pipeline transport is enabled. */
@Configuration
@EnableConfigurationProperties(BrokerProperties.class)
public class BrokerConfig {

  @Bean
  @ConditionalOnProperty(name = "whyql.broker.enabled", havingValue = "true")
  BrokerClient brokerClient(BrokerProperties properties, ObjectMapper objectMapper) {
    return new BrokerClient(properties, objectMapper);
  }
}
