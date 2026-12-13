package com.whyql.whyql.jobs.config;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.Collection;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;

import org.apache.kafka.clients.admin.NewTopic;
import org.apache.kafka.clients.consumer.ConsumerConfig;
import org.apache.kafka.clients.producer.ProducerConfig;
import org.apache.kafka.common.config.SslConfigs;
import org.apache.kafka.common.serialization.StringDeserializer;
import org.apache.kafka.common.serialization.StringSerializer;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.kafka.autoconfigure.KafkaProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.io.ClassPathResource;
import org.springframework.kafka.config.ConcurrentKafkaListenerContainerFactory;
import org.springframework.kafka.core.ConsumerFactory;
import org.springframework.kafka.core.DefaultKafkaConsumerFactory;
import org.springframework.kafka.core.DefaultKafkaProducerFactory;
import org.springframework.kafka.core.KafkaAdmin;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.core.ProducerFactory;

import com.whyql.whyql.jobs.event.JobTopics;

/**
 * Kafka producer/consumer/admin wiring. Payloads are JSON strings (serialized
 * with the shared tools.jackson {@code ObjectMapper}); key = jobId.
 *
 * <p>Properties are built from Boot's {@link KafkaProperties} rather than from
 * scratch, so {@code spring.kafka.*} (notably {@code security.protocol},
 * {@code sasl.*} and {@code ssl.*}) applies to every client. The Aiven project
 * CA is bundled as a classpath resource and injected as PEM text: Boot's
 * {@code ssl.trust-store-location} path calls {@link
 * org.springframework.core.io.Resource#getFile()} and therefore fails inside a
 * packaged jar, while {@code ssl.truststore.certificates} is jar-safe.
 *
 * <p>The admin client also creates the ten pipeline topics on startup. Aiven
 * brokers do not reliably auto-create topics, and a missing stage topic would
 * stall a job after the API had already accepted it.
 */
@Configuration
@ConditionalOnProperty(name = "whyql.broker.enabled", havingValue = "false",
    matchIfMissing = true)
public class KafkaConfig {

  private static final String CA_RESOURCE = "certificate/kafka_ca.pem";

  @Bean
  public ProducerFactory<String, String> producerFactory(KafkaProperties kafkaProperties) {
    Map<String, Object> props = new HashMap<>(kafkaProperties.buildProducerProperties());
    applyTls(props);
    props.put(ProducerConfig.KEY_SERIALIZER_CLASS_CONFIG, StringSerializer.class);
    props.put(ProducerConfig.VALUE_SERIALIZER_CLASS_CONFIG, StringSerializer.class);
    props.put(ProducerConfig.ACKS_CONFIG, "all");
    props.put(ProducerConfig.RETRIES_CONFIG, 3);
    return new DefaultKafkaProducerFactory<>(props);
  }

  @Bean
  public KafkaTemplate<String, String> kafkaTemplate(
      ProducerFactory<String, String> producerFactory) {
    return new KafkaTemplate<>(producerFactory);
  }

  @Bean
  public ConsumerFactory<String, String> consumerFactory(
      KafkaProperties kafkaProperties,
      @Value("${spring.kafka.consumer.group-id:whyql}") String groupId) {
    Map<String, Object> props = new HashMap<>(kafkaProperties.buildConsumerProperties());
    applyTls(props);
    props.put(ConsumerConfig.GROUP_ID_CONFIG, groupId);
    props.put(ConsumerConfig.KEY_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class);
    props.put(ConsumerConfig.VALUE_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class);
    props.put(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest");
    props.put(ConsumerConfig.ENABLE_AUTO_COMMIT_CONFIG, false);
    return new DefaultKafkaConsumerFactory<>(props);
  }

  /**
   * Own listener container factory with plain String payloads. Without it Boot's
   * auto-config installs a JacksonJsonMessageConverter that tries type-mapping
   * and fails on record payloads ("Cannot deserialize String from START_OBJECT").
   * The bean name is the one {@code @KafkaListener} looks up by default, so the
   * auto-configured alternative backs off.
   */
  @Bean
  public ConcurrentKafkaListenerContainerFactory<String, String> kafkaListenerContainerFactory(
      ConsumerFactory<String, String> consumerFactory) {
    ConcurrentKafkaListenerContainerFactory<String, String> factory =
        new ConcurrentKafkaListenerContainerFactory<>();
    factory.setConsumerFactory(consumerFactory);
    return factory;
  }

  /**
   * Creates the stage topics idempotently. Broker defaults are used for
   * partitions and replication factor (both {@code Optional.empty()}) because
   * Aiven plans differ; the broker knows its own topology.
   */
  @Bean
  public KafkaAdmin kafkaAdmin(KafkaProperties kafkaProperties) {
    Map<String, Object> props = new HashMap<>(kafkaProperties.buildAdminProperties());
    applyTls(props);
    KafkaAdmin admin = new KafkaAdmin(props) {
      @Override
      protected Collection<NewTopic> newTopics() {
        return JobTopics.ALL_TOPICS.stream()
            .map(name -> new NewTopic(name, Optional.empty(), Optional.empty()))
            .toList();
      }
    };
    // A broker that is briefly unreachable must not stop the API from booting;
    // the admin retries topic creation when Kafka reconnects.
    admin.setFatalIfBrokerNotAvailable(false);
    return admin;
  }

  private static void applyTls(Map<String, Object> props) {
    Object certificates = props.get(SslConfigs.SSL_TRUSTSTORE_CERTIFICATES_CONFIG);
    if (certificates == null || certificates.toString().isBlank()) {
      certificates = kafkaCa();
      props.put(SslConfigs.SSL_TRUSTSTORE_CERTIFICATES_CONFIG, certificates);
    }
    // Inline PEM certificates are only valid with a PEM trust store. A caller
    // that supplied a trust-store location keeps whatever type it configured.
    if (props.get(SslConfigs.SSL_TRUSTSTORE_LOCATION_CONFIG) == null) {
      props.put(SslConfigs.SSL_TRUSTSTORE_TYPE_CONFIG, "PEM");
    }
  }

  private static String kafkaCa() {
    try {
      return new ClassPathResource(CA_RESOURCE).getContentAsString(StandardCharsets.UTF_8);
    } catch (IOException ex) {
      throw new UncheckedIOException("Cannot read " + CA_RESOURCE, ex);
    }
  }
}
