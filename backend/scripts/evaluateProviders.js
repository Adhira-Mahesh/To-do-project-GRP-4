
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { mkdir, writeFile } from 'node:fs/promises';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load backend environment variables before initializing AI providers.
dotenv.config({
  path: path.resolve(__dirname, '../.env')
});

// Identical test inputs are used for both providers.
const testCases = [
  {
    id: 'TEST-01',
    category: 'Simple personal task',
    task: {
      title: 'Organize my study desk',
      description: 'I want to clean and organize my study desk so I can study comfortably.'
    },
    userPreferences: {
      experienceLevel: 'beginner'
    },
    taskContext: {}
  },
  {
    id: 'TEST-02',
    category: 'Multi-step practical task',
    task: {
      title: 'Prepare for a weekend trip',
      description: 'Plan and prepare for a two-day weekend trip. Include travel arrangements, packing, accommodation confirmation and a basic budget.'
    },
    userPreferences: {
      experienceLevel: 'beginner'
    },
    taskContext: {}
  },
  {
    id: 'TEST-03',
    category: 'Learning task',
    task: {
      title: 'Learn JavaScript fundamentals',
      description: 'Create a learning plan to understand JavaScript variables, data types, functions, arrays, objects, conditions and loops. Include practice activities.'
    },
    userPreferences: {
      experienceLevel: 'beginner',
      learningStyle: 'hands-on'
    },
    taskContext: {}
  },
  {
    id: 'TEST-04',
    category: 'Software development task',
    task: {
      title: 'Implement user authentication',
      description: 'Implement user registration and login for a web application. Include input validation, password hashing, authentication, error handling and testing.'
    },
    userPreferences: {
      experienceLevel: 'intermediate'
    },
    taskContext: {
      projectType: 'Full-stack web application',
      backend: 'Node.js',
      database: 'PostgreSQL'
    }
  },
  {
    id: 'TEST-05',
    category: 'Project planning task',
    task: {
      title: 'Build a team To-Do application',
      description: 'Plan the development of a team To-Do application with task creation, editing, deletion, status tracking, due dates and user authentication. Divide the work into practical implementation steps.'
    },
    userPreferences: {
      experienceLevel: 'intermediate',
      learningStyle: 'theory and hands-on'
    },
    taskContext: {
      projectType: 'Full-stack team project',
      frontend: 'Angular',
      backend: 'Node.js',
      database: 'PostgreSQL'
    }
  }
];

async function evaluateProvider(providerName, generate) {
  console.log(`\n========== ${providerName.toUpperCase()} ==========`);

  const results = [];

  for (const testCase of testCases) {
    console.log(`Running ${testCase.id}: ${testCase.category}`);

    const startTime = performance.now();

    try {
      const result = await generate({
        task: testCase.task,
        userPreferences: testCase.userPreferences,
        taskContext: testCase.taskContext
      });

      const responseTimeMs = Number(
        (performance.now() - startTime).toFixed(2)
      );

      results.push({
        testId: testCase.id,
        category: testCase.category,
        success: true,
        responseTimeMs,
        status: result.status,
        subtaskCount: result.subtasks.length,
        output: result
      });

      console.log(
        `SUCCESS | ${responseTimeMs} ms | ${result.subtasks.length} subtasks`
      );
    } catch (error) {
      const responseTimeMs = Number(
        (performance.now() - startTime).toFixed(2)
      );

      results.push({
        testId: testCase.id,
        category: testCase.category,
        success: false,
        responseTimeMs,
        error: error.message
      });

      console.log(`FAILED | ${responseTimeMs} ms | ${error.message}`);
    }
  }

  const successfulResults = results.filter(item => item.success);

  const averageResponseTimeMs = successfulResults.length
    ? Number(
        (
          successfulResults.reduce(
            (total, item) => total + item.responseTimeMs,
            0
          ) / successfulResults.length
        ).toFixed(2)
      )
    : null;

  return {
    provider: providerName,
    totalTests: testCases.length,
    successfulTests: successfulResults.length,
    failedTests: results.length - successfulResults.length,
    averageResponseTimeMs,
    results
  };
}

async function main() {
  // Import providers only after dotenv has loaded the API keys.
  const { generateWithGemini } = await import(
    '../src/ai/providers/geminiProvider.js'
  );

  const { generateWithGroq } = await import(
    '../src/ai/providers/groqProvider.js'
  );

  const providers = {
    gemini: generateWithGemini,
    groq: generateWithGroq
  };

  if (!process.env.GEMINI_API_KEY || !process.env.GROQ_API_KEY) {
    throw new Error(
      'GEMINI_API_KEY and GROQ_API_KEY must both be configured in backend/.env'
    );
  }

  const evaluationResults = {
    evaluationDate: new Date().toISOString(),
    configuration: {
      geminiModel: 'gemini-3.5-flash-lite',
      groqModel: 'openai/gpt-oss-20b',
      temperature: 0.3,
      testCaseCount: testCases.length,
      prompt: 'Shared TaskFlow task breakdown prompt',
      validation: 'Shared validateBreakdown function'
    },
    testCases,
    providers: {}
  };

  // Sequential execution avoids simultaneous requests affecting latency.
  for (const [providerName, generate] of Object.entries(providers)) {
    evaluationResults.providers[providerName] =
      await evaluateProvider(providerName, generate);
  }

  const outputDirectory = path.resolve(
    __dirname,
    '../evaluation-results'
  );

  await mkdir(outputDirectory, { recursive: true });

  const outputFile = path.join(
    outputDirectory,
    `provider-comparison-${Date.now()}.json`
  );

  await writeFile(
    outputFile,
    JSON.stringify(evaluationResults, null, 2),
    'utf8'
  );

  console.log('\n========== EVALUATION SUMMARY ==========');

  for (const [providerName, result] of Object.entries(
    evaluationResults.providers
  )) {
    console.log(
      `${providerName.toUpperCase()}: ` +
      `${result.successfulTests}/${result.totalTests} successful | ` +
      `Average: ${result.averageResponseTimeMs ?? 'N/A'} ms`
    );
  }

  console.log(`\nFull results saved to:\n${outputFile}`);
}

main().catch(error => {
  console.error('\nEvaluation could not be completed:', error.message);
  process.exitCode = 1;
});
