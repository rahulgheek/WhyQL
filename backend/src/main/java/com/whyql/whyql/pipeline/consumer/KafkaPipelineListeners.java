package com.whyql.whyql.pipeline.consumer;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;

import com.whyql.whyql.jobs.event.JobTopics;

/**
 * Kafka entry points for the stage consumers. Kept in a separate conditional
 * bean so the broker transport can start the same handlers without creating
 * Kafka listener containers.
 */
@Component
@ConditionalOnProperty(name = "whyql.broker.enabled", havingValue = "false",
    matchIfMissing = true)
public class KafkaPipelineListeners {

  private final QueryRequestedConsumer queryRequested;
  private final QueryGeneratedConsumer queryGenerated;
  private final QueryExecutedConsumer queryExecuted;
  private final AnalysisRequestedConsumer analysisRequested;

  public KafkaPipelineListeners(QueryRequestedConsumer queryRequested,
      QueryGeneratedConsumer queryGenerated,
      QueryExecutedConsumer queryExecuted,
      AnalysisRequestedConsumer analysisRequested) {
    this.queryRequested = queryRequested;
    this.queryGenerated = queryGenerated;
    this.queryExecuted = queryExecuted;
    this.analysisRequested = analysisRequested;
  }

  @KafkaListener(topics = JobTopics.QUERY_REQUESTED, groupId = "whyql-query")
  public void onQueryRequested(String payload) {
    queryRequested.onQueryRequested(payload);
  }

  @KafkaListener(topics = JobTopics.QUERY_GENERATED, groupId = "whyql-query")
  public void onQueryGenerated(String payload) {
    queryGenerated.onQueryGenerated(payload);
  }

  @KafkaListener(topics = JobTopics.QUERY_EXECUTED, groupId = "whyql-query")
  public void onQueryExecuted(String payload) {
    queryExecuted.onQueryExecuted(payload);
  }

  @KafkaListener(topics = JobTopics.ANALYSIS_REQUESTED, groupId = "whyql-query")
  public void onAnalysisRequested(String payload) {
    analysisRequested.onAnalysisRequested(payload);
  }
}
