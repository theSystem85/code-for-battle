export const ANSWER_LIMIT = 2000
export const QA_NOTE_LIMIT = 4000

export const isStructuredQuestion = question => typeof question === 'object' && question !== null
export const todoQuestions = record => record.questionInputs ?? record.questions
export const questionText = question => isStructuredQuestion(question) ? question.prompt : question

export function validAnswer(question, value) {
  if (!isStructuredQuestion(question)) return false
  switch (question.type) {
    case 'choice': return question.options.includes(value)
    case 'number': return typeof value === 'number' && Number.isFinite(value) &&
      value >= question.min && value <= question.max
    case 'text': return typeof value === 'string' && value.trim().length > 0 && value.length <= ANSWER_LIMIT
    default: return false
  }
}

export function requirementAnswers(record, feedback) {
  const saved = feedback?.requirements
  return saved?.spec === record.updatedAt ? saved.answers : {}
}

export function unansweredQuestions(record, feedback) {
  const answers = requirementAnswers(record, feedback)
  return todoQuestions(record).filter(question => !isStructuredQuestion(question) || !validAnswer(question, answers[question.id]))
}

export function hasEnoughSpecification(record, feedback) {
  return Boolean(record.complexity && record.acceptanceCriteria.length && !unansweredQuestions(record, feedback).length)
}

export function canApprove(record, feedback, implemented) {
  return ['NEEDS_CLARIFICATION', 'READY', 'PARTIALLY_IMPLEMENTED'].includes(record.status) &&
    hasEnoughSpecification(record, feedback) &&
    record.dependencies.every(id => implemented.has(id))
}

export function approvedForImplementation(record, feedback, implemented) {
  return feedback?.requirements?.spec === record.updatedAt && feedback.requirements.approved === true &&
    canApprove(record, feedback, implemented)
}
