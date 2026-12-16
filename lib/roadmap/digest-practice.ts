import type {
  DigestReviewItem,
  PracticeRound,
  PracticeAttempt,
} from "./digest-types";

function orderOptions(
  question: NonNullable<DigestReviewItem["practice"]>["question"]
) {
  const ids = question.options.map((o) => o.id);
  if (question.kind !== "true_false") {
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(
        (crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * (i + 1)
      );
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
  }
  return ids;
}
export function prepareRound(items: DigestReviewItem[]): PracticeRound {
  const round: PracticeRound = {};
  for (const { id, practice } of items) {
    if (!practice) continue;
    const { question, revision } = practice;
    round[id] = {
      questionId: question.id,
      revision,
      order: orderOptions(question),
    };
  }
  return round;
}
export function pinnedQuestions(round: PracticeRound = {}) {
  return Object.fromEntries(
    Object.entries(round).map(([key, item]) => [key, item.questionId])
  );
}
function matchesPractice(item: DigestReviewItem, attempt?: PracticeAttempt) {
  const set = item.practice;
  if (
    !set ||
    !attempt ||
    set.revision !== attempt.revision ||
    set.question.id !== attempt.questionId
  )
    return false;
  const options = set.question.options;
  return (
    options.length === attempt.order.length &&
    options.every((o) => attempt.order.includes(o.id))
  );
}
export function reconcilePractice(
  items: DigestReviewItem[],
  round: PracticeRound = {}
) {
  const kept: PracticeRound = {};
  let changed = false;
  for (const item of items) {
    const attempt = round[item.id];
    if (!attempt) continue;
    if (matchesPractice(item, attempt)) kept[item.id] = attempt;
    else changed = true;
  }
  return { kept, changed };
}
export function activePractice(
  card: DigestReviewItem | null,
  round: PracticeRound
) {
  if (!card?.practice || !matchesPractice(card, round[card.id])) return null;
  return { attempt: round[card.id], question: card.practice.question };
}
