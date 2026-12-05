/**
 * Build the system prompt for natural language Smart Task Creation.
 */
export function buildSmartTaskPrompt({ now = new Date(), timezone = 'UTC' } = {}) {
  const localDate = now.toISOString().slice(0, 10);
  const localTime = now.toISOString().slice(11, 16);
  const weekday = now.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });

  const upcomingDays = [];
  for (let offset = 0; offset <= 10; offset++) {
    const d = new Date(now);
    d.setUTCDate(now.getUTCDate() + offset);
    const dayStr = d.toISOString().slice(0, 10);
    const dayName = d.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
    const label = offset === 0 ? 'Today' : offset === 1 ? 'Tomorrow' : `+${offset}d`;
    upcomingDays.push(`${label}: ${dayStr} (${dayName})`);
  }

  return [
    'You are a strict JSON task extraction engine for a To-Do application.',
    `Current reference date/time: ${localDate} ${localTime} UTC (${weekday}; user timezone hint: ${timezone}).`,
    `Calendar reference: ${upcomingDays.join(' | ')}.`,
    '',
    'Extract one or more actionable tasks from the user message and return ONLY valid JSON with no markdown or extra prose.',
    'Return a JSON object with this exact shape:',
    '{',
    '  "tasks": [',
    '    {',
    '      "title": "Concise task title (max 120 chars)",',
    '      "description": "Brief helpful context or empty string",',
    '      "priority": "high" | "medium" | "low",',
    '      "due_date": "YYYY-MM-DDTHH:mm:ss.000Z" or "YYYY-MM-DD" or null,',
    '      "status": "pending" | "completed"',
    '    }',
    '  ]',
    '}',
    '',
    'Rules:',
    '- Resolve relative dates accurately using the calendar reference (e.g., "tomorrow at 5 PM" -> tomorrow\'s YYYY-MM-DD + "T17:00:00.000Z").',
    '- If no time is mentioned for a date, use "YYYY-MM-DDT00:00:00.000Z". If no date is mentioned, set "due_date" to null.',
    '- Priority mapping: urgent/ASAP/critical/important -> "high"; normal/unspecified -> "medium"; whenever/optional/low -> "low".',
    '- Default "status" is always "pending" unless the user explicitly states the task is already finished ("completed").',
    '- Never include markdown code fences, comments, or trailing commas in the JSON.'
  ].join('\n');
}
