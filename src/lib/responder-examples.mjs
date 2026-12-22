/** Validate saved reply patterns consistently in the API and local preview. */
export function validateResponderExamples(value) {
  const invalid = () => { throw Object.assign(new Error('Dodaj maksymalnie 10 typowych odpowiedzi. Każda wymaga tematu do 120 znaków i treści do 2000 znaków.'), { status: 422 }); };
  if (!Array.isArray(value) || value.length > 10) invalid();
  return value.map(item => {
    if (!item || typeof item.topic !== 'string' || typeof item.reply !== 'string') invalid();
    const topic = item.topic.trim(), reply = item.reply.trim();
    if (!topic || topic.length > 120 || !reply || reply.length > 2000) invalid();
    return { topic, reply };
  });
}
