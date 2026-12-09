package com.quode.study.internal;

import com.quode.question.QuestionCatalog;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** The study API's requests and responses (docs/specs/M2-exam-prep-mvp.md, Quick quiz). */
final class StudyDtos {

  private StudyDtos() {}

  /**
   * Start a quick quiz (kind ADHOC or none): from topics (with their sub-topics), or from given
   * questions (Retry missed). {@code count} null means all; {@code mode} ALL, UNSEEN or MISSED
   * (default ALL). Or start today's review (kind REVIEW) with {@code extra} NONE (default),
   * KEEP_GOING or LEARN_MORE and nothing else.
   */
  record StartSession(
      @Schema(types = {"string", "null"}) String kind,
      List<UUID> topicIds,
      List<UUID> questionIds,
      Integer count,
      @Schema(types = {"string", "null"}) String mode,
      Boolean shuffle,
      @Schema(
              types = {"string", "null"},
              allowableValues = {"NONE", "KEEP_GOING", "LEARN_MORE"})
          String extra) {}

  /**
   * A question to answer. Choice questions come without their answer (graded by the server);
   * flashcard and open questions carry it, because the screen reveals it before you grade yourself.
   */
  record QuestionCard(
      UUID id,
      QuestionCatalog.Type type,
      String promptMd,
      List<CardOption> options,
      @Schema(types = {"string", "null"}) String answerMd,
      @Schema(types = {"string", "null"}) String explanationMd) {}

  record CardOption(UUID id, String textMd) {}

  /**
   * A session's progress. {@code position} is where you are in the order; {@code current} is the
   * question there, null once every question is answered and nothing moved back. {@code
   * currentAnswer} is your stored answer to it when it is answered already (read-only). {@code
   * states} has one entry per question in order: UNANSWERED, SKIPPED (unanswered, passed over),
   * CORRECT, PARTIAL or WRONG.
   */
  record SessionView(
      UUID id,
      String kind,
      int total,
      int answered,
      int correct,
      int partial,
      int wrong,
      int position,
      List<String> states,
      @Schema(types = {"object", "null"}) QuestionCard current,
      @Schema(types = {"object", "null"}) StoredAnswer currentAnswer,
      @Schema(types = {"string", "null"}) Instant finishedAt) {}

  /**
   * An answer given earlier in this session, with its feedback: {@code selectedOptionIds} for
   * choice questions, {@code grade} for self-graded ones.
   */
  record StoredAnswer(
      String outcome,
      List<UUID> selectedOptionIds,
      @Schema(types = {"string", "null"}) String grade,
      List<UUID> correctOptionIds,
      @Schema(types = {"string", "null"}) String answerMd,
      @Schema(types = {"string", "null"}) String explanationMd) {}

  /** Where to go in the session's order: 0 to total − 1. */
  record MoveTo(Integer position) {}

  /**
   * An answer: {@code selectedOptionIds} for choice questions, {@code grade} (GOT_IT, PARTIAL,
   * MISSED) for flashcard and open questions.
   */
  record AnswerInput(
      UUID questionId,
      List<UUID> selectedOptionIds,
      @Schema(types = {"string", "null"}) String grade) {}

  /** How the answer went, with what to show after it. */
  record AnswerResult(
      String outcome,
      List<UUID> correctOptionIds,
      @Schema(types = {"string", "null"}) String answerMd,
      @Schema(types = {"string", "null"}) String explanationMd,
      SessionView session) {}

  /** The score, and the questions to retry (wrong or partial). */
  record FinishResult(
      int total,
      int answered,
      int correct,
      int partial,
      int wrong,
      List<UUID> missedQuestionIds,
      List<MissedQuestion> missed) {}

  /** A question to practise again, for the results list. */
  record MissedQuestion(UUID id, String promptMd) {}
}
