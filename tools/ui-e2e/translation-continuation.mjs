export async function continueTranslation(first, maxAttempts, prepare, resume) {
  let attempts = 1;
  let outcome = first;
  const failures = [];
  while (outcome.phase === 'failed') {
    failures.push(outcome.status);
    if (attempts >= maxAttempts)
      throw new Error(
        `Translation stopped before publication after ${attempts} attempt(s): ${outcome.status}`,
      );
    await prepare();
    attempts++;
    outcome = await resume();
  }
  if (outcome.phase !== 'ready') throw new Error(`Unexpected translation phase: ${outcome.phase}`);
  return { ...outcome, attempts, failures };
}
