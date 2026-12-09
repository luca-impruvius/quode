package com.quode.study.internal;

import com.quode.study.StudySessions;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Kept apart from StudyService, which needs the review queue: no circular dependency. A session is
 * open while some question is unanswered: its position can be moved back to an answered one, so it
 * doesn't tell.
 */
@Service
class StudySessionsQuery implements StudySessions {

  private final JdbcTemplate jdbc;

  StudySessionsQuery(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  @Override
  @Transactional(readOnly = true)
  public Optional<UUID> unfinishedReview(UUID ownerId, Instant since) {
    return jdbc
        .queryForList(
            "select s.id from study_session s where s.owner_id = ? and s.kind = 'REVIEW'"
                + " and s.finished_at is null and cardinality(s.question_order)"
                + " > (select count(*) from attempt a where a.session_id = s.id)"
                + " and s.started_at >= ? order by s.started_at desc, s.id desc limit 1",
            UUID.class,
            ownerId,
            Timestamp.from(since))
        .stream()
        .findFirst();
  }
}
