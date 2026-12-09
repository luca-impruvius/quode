package com.quode.study.internal;

import com.quode.question.QuestionCatalog;
import com.quode.question.QuestionCatalog.StudyQuestion;
import com.quode.shared.ConflictException;
import com.quode.shared.NotFoundException;
import com.quode.study.AttemptRecorded;
import com.quode.study.ReviewQueueSource;
import com.quode.study.StudySessions;
import com.quode.study.internal.StudyDtos.AnswerInput;
import com.quode.study.internal.StudyDtos.AnswerResult;
import com.quode.study.internal.StudyDtos.CardOption;
import com.quode.study.internal.StudyDtos.FinishResult;
import com.quode.study.internal.StudyDtos.MissedQuestion;
import com.quode.study.internal.StudyDtos.MoveTo;
import com.quode.study.internal.StudyDtos.QuestionCard;
import com.quode.study.internal.StudyDtos.SessionView;
import com.quode.study.internal.StudyDtos.StartSession;
import com.quode.study.internal.StudyDtos.StoredAnswer;
import java.sql.Array;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.random.RandomGenerator;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Study sessions: quick quizzes (ADHOC, docs/specs/M2-exam-prep-mvp.md) and daily reviews (REVIEW,
 * docs/specs/M3-daily-review.md). A session snapshots its question order and takes one answer per
 * question, in any order: you can skip ahead and come back. An answered question is locked. The
 * position (column current_index) is where you are, so the session resumes there. Every method is
 * per owner.
 */
@Service
class StudyService {

  static final int MAX_QUESTIONS = 2_000;
  static final int MAX_TOPICS = 100;

  static final String NOT_FOUND = "Study session not found.";
  static final String BAD_START =
      "Start a quiz with 1–100 topicIds or questionIds, count 1–2,000 or none for all (up to"
          + " 2,000), mode ALL, UNSEEN or MISSED.";
  static final String NONE_MATCH = "No questions to study here yet.";
  static final String NOT_IN_SESSION =
      "This question isn't part of this session. Reload to continue where it is.";
  static final String ALREADY_ANSWERED =
      "You've answered this question already; an answer can't be changed. Reload to see it.";
  static final String BAD_POSITION = "Go to a question of this session: 0 to total − 1.";
  static final String FINISHED = "This quiz is finished.";
  static final String CHOICE_NEEDS_OPTIONS = "Choose your options; choice questions are graded.";
  static final String UNKNOWN_OPTION = "One of the chosen options isn't part of this question.";
  static final String NEEDS_GRADE = "Grade yourself: GOT_IT, PARTIAL or MISSED.";
  static final String BAD_REVIEW =
      "Start a review with extra NONE, KEEP_GOING or LEARN_MORE, and no topics, questions, count,"
          + " mode or shuffle.";
  static final String NOTHING_TO_REVIEW = "Nothing to review right now.";

  enum Mode {
    ALL,
    UNSEEN,
    MISSED
  }

  /** A started session; {@code created} false when today's unfinished review was returned. */
  record Started(SessionView session, boolean created) {}

  private record Session(
      UUID id, String kind, List<UUID> order, int currentIndex, Instant finishedAt) {}

  private final NamedParameterJdbcTemplate jdbc;
  private final QuestionCatalog catalog;
  private final ApplicationEventPublisher events;
  private final ReviewQueueSource reviewQueue;
  private final StudySessions sessions;
  private final RandomGenerator random;

  StudyService(
      NamedParameterJdbcTemplate jdbc,
      QuestionCatalog catalog,
      ApplicationEventPublisher events,
      ReviewQueueSource reviewQueue,
      StudySessions sessions) {
    this.jdbc = jdbc;
    this.catalog = catalog;
    this.events = events;
    this.reviewQueue = reviewQueue;
    this.sessions = sessions;
    this.random = RandomGenerator.getDefault();
  }

  @Transactional
  Started start(UUID ownerId, StartSession input) {
    if ("REVIEW".equalsIgnoreCase(input.kind())) {
      return startReview(ownerId, input);
    }
    Mode mode = parse(input.mode() == null ? "ALL" : input.mode());
    boolean fromQuestions = input.questionIds() != null && !input.questionIds().isEmpty();
    boolean fromTopics = input.topicIds() != null && !input.topicIds().isEmpty();
    if ((input.kind() != null && !"ADHOC".equalsIgnoreCase(input.kind()))
        || input.extra() != null
        || mode == null
        || fromQuestions == fromTopics
        || (input.count() != null && (input.count() < 1 || input.count() > MAX_QUESTIONS))
        || (fromQuestions && input.questionIds().size() > MAX_QUESTIONS)
        || (fromTopics && input.topicIds().size() > MAX_TOPICS)) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, BAD_START);
    }
    List<UUID> candidates =
        new ArrayList<>(
            fromQuestions
                ? catalog.keepStudyable(ownerId, input.questionIds())
                : catalog.studyableIds(ownerId, input.topicIds()));
    if (mode != Mode.ALL) {
      Set<UUID> keep = filterBy(ownerId, candidates, mode);
      candidates.removeIf(id -> !keep.contains(id));
    }
    if (Boolean.TRUE.equals(input.shuffle())) {
      Collections.shuffle(candidates, random);
    }
    int count = input.count() == null ? MAX_QUESTIONS : input.count();
    List<UUID> order = candidates.subList(0, Math.min(count, candidates.size()));
    if (order.isEmpty()) {
      throw new ConflictException(NONE_MATCH);
    }
    return new Started(view(ownerId, find(ownerId, insert(ownerId, "ADHOC", order), false)), true);
  }

  // Today's unfinished review comes back, whatever extra asks for: finish it first (the spec's
  // Resume). An unfinished one from an earlier day is left behind.
  private Started startReview(UUID ownerId, StartSession input) {
    ReviewQueueSource.Extra extra = parseExtra(input.extra());
    if (extra == null
        || (input.topicIds() != null && !input.topicIds().isEmpty())
        || (input.questionIds() != null && !input.questionIds().isEmpty())
        || input.count() != null
        || input.mode() != null
        || input.shuffle() != null) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, BAD_REVIEW);
    }
    // One review start at a time per owner: a double tap must not build two sessions.
    jdbc.getJdbcTemplate()
        .query(
            "select pg_advisory_xact_lock(hashtextextended(?, 0))", rs -> {}, "review:" + ownerId);
    Optional<UUID> open = sessions.unfinishedReview(ownerId, reviewQueue.startOfToday(ownerId));
    if (open.isPresent()) {
      return new Started(view(ownerId, find(ownerId, open.get(), false)), false);
    }
    List<UUID> order = reviewQueue.next(ownerId, extra);
    if (order.isEmpty()) {
      throw new ConflictException(NOTHING_TO_REVIEW);
    }
    return new Started(view(ownerId, find(ownerId, insert(ownerId, "REVIEW", order), false)), true);
  }

  private static ReviewQueueSource.Extra parseExtra(String extra) {
    if (extra == null) {
      return ReviewQueueSource.Extra.NONE;
    }
    for (ReviewQueueSource.Extra e : ReviewQueueSource.Extra.values()) {
      if (e.name().equalsIgnoreCase(extra)) {
        return e;
      }
    }
    return null;
  }

  private UUID insert(UUID ownerId, String kind, List<UUID> order) {
    // A real uuid[] (named parameters would expand an array into a list of values).
    return jdbc.getJdbcTemplate()
        .execute(
            (ConnectionCallback<UUID>)
                con -> {
                  try (PreparedStatement ps =
                      con.prepareStatement(
                          "insert into study_session (owner_id, kind, question_order)"
                              + " values (?, ?, ?) returning id")) {
                    ps.setObject(1, ownerId);
                    ps.setString(2, kind);
                    ps.setArray(3, con.createArrayOf("uuid", order.toArray()));
                    try (ResultSet rs = ps.executeQuery()) {
                      rs.next();
                      return rs.getObject(1, UUID.class);
                    }
                  }
                });
  }

  @Transactional(readOnly = true)
  SessionView get(UUID ownerId, UUID id) {
    return view(ownerId, find(ownerId, id, false));
  }

  @Transactional
  AnswerResult answer(UUID ownerId, UUID id, AnswerInput input) {
    Session session = find(ownerId, id, true);
    if (session.finishedAt() != null) {
      throw new ConflictException(FINISHED);
    }
    int index = input.questionId() == null ? -1 : session.order().indexOf(input.questionId());
    if (index < 0) {
      throw new ConflictException(NOT_IN_SESSION);
    }
    StudyQuestion question =
        catalog.find(ownerId, List.of(input.questionId())).get(input.questionId());
    if (question == null) {
      throw new NotFoundException(NOT_FOUND);
    }
    Graded graded = grade(question, input);
    Graded stored = storedAttempt(id, question.id());
    if (stored != null) {
      // Answered already: locked. The same answer again is a retry whose first response was lost:
      // it gets its stored result back and is counted once. A different one is refused.
      if (!graded.given().equals(stored.given()) || !graded.by().equals(stored.by())) {
        throw new ConflictException(ALREADY_ANSWERED);
      }
      return result(ownerId, id, question, stored.outcome());
    }
    Timestamp answeredAt =
        jdbc.queryForObject(
            "insert into attempt (session_id, owner_id, question_id, outcome, given_answer,"
                + " graded_by) values (:session, :owner, :question, :outcome, :given, :by)"
                + " returning answered_at",
            new MapSqlParameterSource("session", id)
                .addValue("owner", ownerId)
                .addValue("question", question.id())
                .addValue("outcome", graded.outcome())
                .addValue("given", graded.given())
                .addValue("by", graded.by()),
            Timestamp.class);
    // On to the next unanswered question after this one, wrapping round to the skipped ones; past
    // the end once every question is answered.
    Map<UUID, String> outcomes = outcomes(id);
    int size = session.order().size();
    int next = size;
    for (int step = 1; step <= size; step++) {
      int i = (index + step) % size;
      if (!outcomes.containsKey(session.order().get(i))) {
        next = i;
        break;
      }
    }
    jdbc.update(
        "update study_session set current_index = :next where id = :id",
        new MapSqlParameterSource("id", id).addValue("next", next));
    events.publishEvent(
        new AttemptRecorded(
            ownerId, id, session.kind(), question.id(), graded.outcome(), answeredAt.toInstant()));
    return result(ownerId, id, question, graded.outcome());
  }

  private AnswerResult result(UUID ownerId, UUID id, StudyQuestion question, String outcome) {
    List<UUID> correct =
        question.options().stream()
            .filter(StudyQuestion.Option::correct)
            .map(StudyQuestion.Option::id)
            .toList();
    return new AnswerResult(
        outcome,
        correct,
        question.answerMd(),
        question.explanationMd(),
        view(ownerId, find(ownerId, id, false)));
  }

  @Transactional
  SessionView move(UUID ownerId, UUID id, MoveTo input) {
    Session session = find(ownerId, id, true);
    if (session.finishedAt() != null) {
      throw new ConflictException(FINISHED);
    }
    Integer to = input.position();
    if (to == null || to < 0 || to >= session.order().size()) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, BAD_POSITION);
    }
    jdbc.update(
        "update study_session set current_index = :to where id = :id",
        new MapSqlParameterSource("id", id).addValue("to", to));
    return view(ownerId, find(ownerId, id, false));
  }

  // At most one: an attempt is unique per session and question.
  private Graded storedAttempt(UUID sessionId, UUID questionId) {
    return jdbc
        .query(
            "select outcome, given_answer, graded_by from attempt"
                + " where session_id = :session and question_id = :question",
            new MapSqlParameterSource("session", sessionId).addValue("question", questionId),
            (rs, n) ->
                new Graded(
                    rs.getString("outcome"),
                    rs.getString("given_answer"),
                    rs.getString("graded_by")))
        .stream()
        .findFirst()
        .orElse(null);
  }

  @Transactional
  FinishResult finish(UUID ownerId, UUID id) {
    Session session = find(ownerId, id, true);
    if (session.finishedAt() == null) {
      jdbc.update(
          "update study_session set finished_at = now() where id = :id",
          new MapSqlParameterSource("id", id));
    }
    Map<UUID, String> outcomes = outcomes(id);
    int correct = 0;
    int partial = 0;
    int wrong = 0;
    List<UUID> missed = new ArrayList<>();
    for (UUID question : session.order()) {
      String outcome = outcomes.get(question);
      if (outcome == null) {
        continue;
      }
      switch (outcome) {
        case "CORRECT" -> correct++;
        case "PARTIAL" -> partial++;
        default -> wrong++;
      }
      if (!"CORRECT".equals(outcome)) {
        missed.add(question);
      }
    }
    Map<UUID, StudyQuestion> prompts = catalog.find(ownerId, missed);
    List<MissedQuestion> missedList =
        missed.stream()
            .filter(prompts::containsKey)
            .map(q -> new MissedQuestion(q, prompts.get(q).promptMd()))
            .toList();
    return new FinishResult(
        session.order().size(), outcomes.size(), correct, partial, wrong, missed, missedList);
  }

  private record Graded(String outcome, String given, String by) {}

  // Choice questions are graded at once (MULTIPLE_CHOICE all-or-nothing); the others self-graded.
  private static Graded grade(StudyQuestion question, AnswerInput input) {
    if (question.type().isChoice()) {
      if (input.selectedOptionIds() == null || input.grade() != null) {
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, CHOICE_NEEDS_OPTIONS);
      }
      Set<UUID> chosen = new HashSet<>(input.selectedOptionIds());
      Set<UUID> all = new HashSet<>();
      Set<UUID> right = new HashSet<>();
      question
          .options()
          .forEach(
              o -> {
                all.add(o.id());
                if (o.correct()) {
                  right.add(o.id());
                }
              });
      if (!all.containsAll(chosen)) {
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, UNKNOWN_OPTION);
      }
      String given =
          chosen.stream().map(u -> "\"" + u + "\"").sorted().toList().toString().replace(" ", "");
      // A question edited back to having no correct option can't be answered right.
      boolean correct = !right.isEmpty() && chosen.equals(right);
      return new Graded(correct ? "CORRECT" : "WRONG", given, "AUTO");
    }
    String grade = input.grade() == null ? "" : input.grade().toUpperCase(Locale.ROOT);
    String outcome =
        switch (grade) {
          case "GOT_IT" -> "CORRECT";
          case "PARTIAL" -> "PARTIAL";
          case "MISSED" -> "WRONG";
          default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST, NEEDS_GRADE);
        };
    if (input.selectedOptionIds() != null && !input.selectedOptionIds().isEmpty()) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, NEEDS_GRADE);
    }
    return new Graded(outcome, "\"" + grade + "\"", "SELF");
  }

  // UNSEEN: never answered by this user. MISSED: the latest answer was wrong or partial.
  private Set<UUID> filterBy(UUID ownerId, List<UUID> candidates, Mode mode) {
    if (candidates.isEmpty()) {
      return Set.of();
    }
    List<Map<String, Object>> latest =
        jdbc.queryForList(
            "select distinct on (question_id) question_id, outcome from attempt"
                + " where owner_id = :owner and question_id in (:ids)"
                + " order by question_id, answered_at desc, id desc",
            new MapSqlParameterSource("owner", ownerId).addValue("ids", candidates));
    Set<UUID> seen = new HashSet<>();
    Set<UUID> missed = new HashSet<>();
    for (Map<String, Object> row : latest) {
      UUID question = (UUID) row.get("question_id");
      seen.add(question);
      if (!"CORRECT".equals(row.get("outcome"))) {
        missed.add(question);
      }
    }
    if (mode == Mode.MISSED) {
      return missed;
    }
    Set<UUID> unseen = new HashSet<>(candidates);
    unseen.removeAll(seen);
    return unseen;
  }

  private Map<UUID, String> outcomes(UUID sessionId) {
    Map<UUID, String> outcomes = new java.util.HashMap<>();
    jdbc.query(
        "select question_id, outcome from attempt where session_id = :id",
        new MapSqlParameterSource("id", sessionId),
        (ResultSet rs) -> {
          outcomes.put(rs.getObject("question_id", UUID.class), rs.getString("outcome"));
        });
    return outcomes;
  }

  // Another user's session looks like a missing one. {@code lock}: until commit, so two answers to
  // the same question can't both be counted.
  private Session find(UUID ownerId, UUID id, boolean lock) {
    List<Session> found =
        jdbc.query(
            "select id, kind, question_order, current_index, finished_at from study_session"
                + " where id = :id and owner_id = :owner"
                + (lock ? " for update" : ""),
            new MapSqlParameterSource("id", id).addValue("owner", ownerId),
            (rs, n) -> session(rs));
    if (found.isEmpty()) {
      throw new NotFoundException(NOT_FOUND);
    }
    return found.getFirst();
  }

  private static Session session(ResultSet rs) throws SQLException {
    Array array = rs.getArray("question_order");
    List<UUID> order = List.of((UUID[]) array.getArray());
    Timestamp finished = rs.getTimestamp("finished_at");
    return new Session(
        rs.getObject("id", UUID.class),
        rs.getString("kind"),
        order,
        rs.getInt("current_index"),
        finished == null ? null : finished.toInstant());
  }

  private SessionView view(UUID ownerId, Session session) {
    Map<UUID, String> outcomes = outcomes(session.id());
    List<UUID> order = session.order();
    int position = session.currentIndex();
    // Skipped: unanswered, with a later question answered or where you are now.
    int furthest = position;
    for (int i = 0; i < order.size(); i++) {
      if (outcomes.containsKey(order.get(i))) {
        furthest = Math.max(furthest, i);
      }
    }
    List<String> states = new ArrayList<>(order.size());
    int correct = 0;
    int partial = 0;
    int wrong = 0;
    for (int i = 0; i < order.size(); i++) {
      String outcome = outcomes.get(order.get(i));
      if (outcome == null) {
        states.add(i < furthest ? "SKIPPED" : "UNANSWERED");
        continue;
      }
      states.add(outcome);
      switch (outcome) {
        case "CORRECT" -> correct++;
        case "PARTIAL" -> partial++;
        default -> wrong++;
      }
    }
    QuestionCard current = null;
    StoredAnswer currentAnswer = null;
    if (position < order.size()) {
      UUID here = order.get(position);
      StudyQuestion q = catalog.find(ownerId, List.of(here)).get(here);
      if (q != null) {
        current =
            new QuestionCard(
                q.id(),
                q.type(),
                q.promptMd(),
                q.options().stream().map(o -> new CardOption(o.id(), o.textMd())).toList(),
                q.type().isChoice() ? null : q.answerMd(),
                q.type().isChoice() ? null : q.explanationMd());
        if (outcomes.containsKey(here)) {
          currentAnswer = storedAnswer(q, storedAttempt(session.id(), here));
        }
      }
    }
    return new SessionView(
        session.id(),
        session.kind(),
        order.size(),
        outcomes.size(),
        correct,
        partial,
        wrong,
        position,
        states,
        current,
        currentAnswer,
        session.finishedAt());
  }

  // given_answer is the JSON written by grade(): ["id",...] for choices, "GRADE" for the rest. The
  // feedback follows the question as it is now (edited mid-quiz, rule 8); the outcome is the stored
  // one, and a chosen option since removed simply isn't shown.
  private static StoredAnswer storedAnswer(StudyQuestion question, Graded stored) {
    String given = stored.given() == null ? "null" : stored.given();
    List<UUID> selected = new ArrayList<>();
    String grade = null;
    if (given.startsWith("[")) {
      for (String part : given.replaceAll("[\\[\\]\"\\s]", "").split(",")) {
        if (!part.isEmpty()) {
          selected.add(UUID.fromString(part));
        }
      }
    } else if (given.startsWith("\"")) {
      grade = given.replace("\"", "");
    }
    List<UUID> correct =
        question.options().stream()
            .filter(StudyQuestion.Option::correct)
            .map(StudyQuestion.Option::id)
            .toList();
    return new StoredAnswer(
        stored.outcome(), selected, grade, correct, question.answerMd(), question.explanationMd());
  }

  private static Mode parse(String mode) {
    for (Mode m : Mode.values()) {
      if (m.name().equalsIgnoreCase(mode)) {
        return m;
      }
    }
    return null;
  }
}
