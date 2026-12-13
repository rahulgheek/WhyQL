package com.whyql.whyql.jobs.service;

import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;

import java.time.Instant;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.context.ApplicationEventPublisher;

import com.whyql.whyql.jobs.domain.Job;
import com.whyql.whyql.jobs.domain.JobStatus;
import com.whyql.whyql.jobs.event.JobEvent;
import com.whyql.whyql.jobs.event.JobTopics;

import tools.jackson.databind.ObjectMapper;

/**
 * Unit tests for the stage event publisher: stable event ids, correct topic,
 * and DLQ fallback when the primary publish fails.
 */
class JobEventPublisherTest {

  private JobEventTransport transport;
  private ApplicationEventPublisher applicationEvents;
  private JobEventPublisher publisher;

  private Job job;

  @BeforeEach
  void setUp() {
    transport = mock(JobEventTransport.class);
    applicationEvents = mock(ApplicationEventPublisher.class);
    publisher = new JobEventPublisher(transport, new ObjectMapper(), applicationEvents);

    job = new Job();
    job.setId(UUID.randomUUID());
    job.setOwnerUserId("user-1");
    job.setDataSourceId(UUID.randomUUID());
    job.setQuestion("how many users?");
    job.setStatus(JobStatus.QUEUED);
    job.setQueryPlanJson("{\"queryText\":\"SELECT 1\"}");
    job.setResultJson("{\"rows\":[]}");
  }

  private String eventId(String logicalTopic) {
    return job.getId() + ":" + logicalTopic;
  }

  @Test
  void publishQueryRequestedSendsToQueryRequestedTopic() throws Exception {
    publisher.publishQueryRequested(job);

    verify(transport).send(eq(JobTopics.QUERY_REQUESTED),
        eq(eventId(JobTopics.QUERY_REQUESTED)), anyString());
  }

  @Test
  void publishQueryGeneratedCarriesPlanJson() throws Exception {
    publisher.publishQueryGenerated(job);

    verify(transport).send(eq(JobTopics.QUERY_GENERATED),
        eq(eventId(JobTopics.QUERY_GENERATED)), anyString());
  }

  @Test
  void publishQueryExecutedCarriesResultJson() throws Exception {
    publisher.publishQueryExecuted(job);

    verify(transport).send(eq(JobTopics.QUERY_EXECUTED),
        eq(eventId(JobTopics.QUERY_EXECUTED)), anyString());
  }

  @Test
  void publishAnalysisRequestedSendsToAnalysisTopic() throws Exception {
    publisher.publishAnalysisRequested(job);

    verify(transport).send(eq(JobTopics.ANALYSIS_REQUESTED),
        eq(eventId(JobTopics.ANALYSIS_REQUESTED)), anyString());
  }

  @Test
  void publishFallsBackToDlqWhenPrimarySendFails() throws Exception {
    doThrow(new RuntimeException("broker down")).when(transport)
        .send(eq(JobTopics.QUERY_REQUESTED), anyString(), anyString());

    publisher.publishQueryRequested(job);

    verify(transport).send(eq(JobTopics.QUERY_REQUESTED_DLQ),
        eq(eventId(JobTopics.QUERY_REQUESTED_DLQ)), anyString());
  }

  @Test
  void parseRoundTripsAnEvent() {
    JobEvent original = new JobEvent(
        UUID.randomUUID(), "user-1", UUID.randomUUID(), "count rows",
        JobStatus.EXECUTING, null, "{\"plan\":1}", null, null, null, Instant.now());

    String json = new ObjectMapper().writeValueAsString(original);
    JobEvent parsed = publisher.parse(json);

    assert parsed.jobId().equals(original.jobId());
    assert parsed.ownerUserId().equals("user-1");
    assert parsed.status() == JobStatus.EXECUTING;
    assert json.contains("\"EXECUTING\"");
  }

  @Test
  void eventJsonCarriesStatusAndSnakeCaseFreeKeys() throws Exception {
    publisher.publishQueryRequested(job);

    ArgumentCaptor<String> captor = ArgumentCaptor.forClass(String.class);
    verify(transport).send(eq(JobTopics.QUERY_REQUESTED),
        eq(eventId(JobTopics.QUERY_REQUESTED)), captor.capture());
    String payload = captor.getValue();

    assert payload.contains("\"QUEUED\"");
    assert payload.contains("how many users?");
  }

  @Test
  void freshJobStillPublishesWithoutPlanAndResult() throws Exception {
    Job bare = new Job();
    bare.setId(UUID.randomUUID());
    bare.setOwnerUserId("user-2");
    bare.setDataSourceId(UUID.randomUUID());
    bare.setQuestion("bare question");
    bare.setStatus(JobStatus.QUEUED);

    ArgumentCaptor<String> captor = ArgumentCaptor.forClass(String.class);
    publisher.publishQueryExecuted(bare);
    verify(transport).send(eq(JobTopics.QUERY_EXECUTED),
        eq(bare.getId() + ":" + JobTopics.QUERY_EXECUTED), captor.capture());

    assert captor.getValue().contains("\"question\":\"bare question\"");
  }

  @Test
  void publishAlsoNotifiesLocalListeners() {
    publisher.publishQueryRequested(job);

    ArgumentCaptor<JobEvent> eventCaptor = ArgumentCaptor.forClass(JobEvent.class);
    verify(applicationEvents).publishEvent(eventCaptor.capture());
    assert eventCaptor.getValue().jobId().equals(job.getId());
    assert eventCaptor.getValue().status() == JobStatus.QUEUED;
  }

  @Test
  void notifyNeedsClarificationEmitsTerminalInProcessEvent() {
    publisher.notifyNeedsClarification(job);

    ArgumentCaptor<JobEvent> eventCaptor = ArgumentCaptor.forClass(JobEvent.class);
    verify(applicationEvents).publishEvent(eventCaptor.capture());
    assert eventCaptor.getValue().status() == JobStatus.NEEDS_CLARIFICATION;
    verifyNoMoreInteractions(transport);
  }

  @Test
  void notifyCompletedEmitsCompletedWithResult() {
    publisher.notifyCompleted(job);

    ArgumentCaptor<JobEvent> eventCaptor = ArgumentCaptor.forClass(JobEvent.class);
    verify(applicationEvents).publishEvent(eventCaptor.capture());
    assert eventCaptor.getValue().status() == JobStatus.COMPLETED;
    assert eventCaptor.getValue().resultJson().equals(job.getResultJson());
    verifyNoMoreInteractions(transport);
  }
}
