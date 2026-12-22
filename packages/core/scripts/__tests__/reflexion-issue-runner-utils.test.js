const {
  extractRunIdMarker,
  extractProcessedCommentIdMarker,
  formatRunnerComment,
  extractYamlBlock,
  validateAnswers,
} = require('../reflexion-issue-runner-utils.cjs');

describe('reflexion-issue-runner-utils', () => {
  describe('extractRunIdMarker', () => {
    it('should extract a valid marker', () => {
      const body = 'Some text\n<!-- reflexion-run:987654321 -->\nMore text';
      expect(extractRunIdMarker(body)).toBe('987654321');
    });
  });

  describe('extractProcessedCommentIdMarker', () => {
    it('should extract a valid marker', () => {
      const body = 'Some text\n<!-- processed-comment-id:444555 -->\nMore text';
      expect(extractProcessedCommentIdMarker(body)).toBe('444555');
    });
  });

  describe('formatRunnerComment', () => {
    it('should format a diagnostic error message', () => {
      const result = formatRunnerComment({
        runId: '123',
        diagnostic: 'Something went wrong',
      });
      expect(result).toContain('<!-- reflexion-run:123 -->');
      expect(result).toContain('### 🚨 Reflexion Loop Error');
    });

    it('should include processed-comment-id marker', () => {
      const result = formatRunnerComment({
        runId: '123',
        triggeringCommentId: '888',
        diagnostic: 'Something went wrong',
      });
      expect(result).toContain('<!-- processed-comment-id:888 -->');
    });

    it('should include the plan block on the interview path', () => {
      const result = formatRunnerComment({
        runId: '123',
        plan: 'My generated plan',
        interviewQuestions: 'Question 1',
      });
      expect(result).toContain('<details><summary><b>📋 Current plan — take it as-is to build now, or answer the questions below to refine and get an updated plan.</b></summary>');
      expect(result).toContain('```markdown\nMy generated plan\n```');
      
      const planIndex = result.indexOf('📋 Current plan');
      const questionsIndex = result.indexOf('#### Questions');
      expect(planIndex).toBeLessThan(questionsIndex);
    });

    it('should include the plan block on the approve path', () => {
      const result = formatRunnerComment({
        runId: '123',
        plan: 'My approved plan',
        idePrompt: 'Prompt text',
      });
      expect(result).toContain('<details><summary><b>📋 Approved plan — copy/paste to build in your IDE (plan skill optional)</b></summary>');
      expect(result).toContain('```markdown\nMy approved plan\n```');
      
      const planIndex = result.indexOf('📋 Approved plan');
      const promptIndex = result.indexOf('ide-prompt.md');
      expect(planIndex).toBeLessThan(promptIndex);
    });

    it('should truncate the plan if the total length exceeds 60000 characters', () => {
      const longPlan = 'A'.repeat(70000);
      const result = formatRunnerComment({
        runId: '123',
        plan: longPlan,
      });
      expect(result.length).toBeLessThanOrEqual(60500); // 60000 limit + a little buffer just in case
      expect(result).toContain('… plan truncated; full plan.md is in the run artifact `reflexion-state-<issue>`');
    });

    it('should not include the plan on the diagnostic error path', () => {
      const result = formatRunnerComment({
        runId: '123',
        plan: 'My plan',
        diagnostic: 'Something went wrong',
      });
      expect(result).not.toContain('📋');
      expect(result).not.toContain('My plan');
    });
  });

  describe('extractYamlBlock', () => {
    it('should extract a standard yaml block', () => {
      const body = 'Here is the yaml:\n```yaml\nfoo: bar\n```';
      expect(extractYamlBlock(body).trim()).toBe('foo: bar');
    });

    it('should extract a yml block', () => {
      const body = 'Here is the yml:\n```yml\nfoo: bar\n```';
      expect(extractYamlBlock(body).trim()).toBe('foo: bar');
    });

    it('should extract a yaml answers: block', () => {
      const body = 'Here is the answers:\n```yaml answers:\nfoo: bar\n```';
      expect(extractYamlBlock(body).trim()).toBe('foo: bar');
    });

    it('should extract a yml answers: block', () => {
      const body = 'Here is the answers:\n```yml answers:\nfoo: bar\n```';
      expect(extractYamlBlock(body).trim()).toBe('foo: bar');
    });

    it('should extract an answers: block', () => {
      const body = 'Here is the answers:\n```answers:\nfoo: bar\n```';
      expect(extractYamlBlock(body).trim()).toBe('foo: bar');
    });

    it('should extract a bare block starting with runId:', () => {
      const body = 'Here is the bare block:\n```\nrunId: "123"\n```';
      expect(extractYamlBlock(body).trim()).toBe('runId: "123"');
    });

    it('should extract a bare block starting with answers:', () => {
      const body = 'Here is the bare block:\n```\nanswers:\n  - id: q1\n```';
      expect(extractYamlBlock(body).trim()).toBe('answers:\n  - id: q1');
    });

    it('should return null for non-matching code blocks (e.g., js)', () => {
      const body = 'Some js code:\n```js\nconsole.log(1);\n```';
      expect(extractYamlBlock(body)).toBeNull();
    });

    it('should return null for a bare block that does not start with runId or answers', () => {
      const body = 'Some text:\n```\nfoo: bar\n```';
      expect(extractYamlBlock(body)).toBeNull();
    });
  });

  describe('validateAnswers', () => {
    it('validates correct answers structure', () => {
      const valid = {
        runId: '987',
        decisions: [{ id: 'q1', answer: 'because' }],
      };
      const res = validateAnswers(valid);
      expect(res.success).toBe(true);
    });

    it('validates directive only', () => {
      const valid = {
        runId: '987',
        directive: 'approve',
      };
      const res = validateAnswers(valid);
      expect(res.success).toBe(true);
    });

    it('fails on missing runId', () => {
      const invalid = {
        decisions: [{ id: 'q1', answer: 'because' }],
      };
      const res = validateAnswers(invalid);
      expect(res.success).toBe(false);
    });
  });
});
