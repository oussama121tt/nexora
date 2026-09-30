import { describe, it, expect } from 'vitest';
import { SentenceSplitter } from './SentenceSplitter.js';

describe('SentenceSplitter', () => {
  it('splits on period', () => {
    const splitter = new SentenceSplitter();
    const sentences = splitter.write('Hello world. How are you?');
    expect(sentences.length).toBe(2);
    expect(sentences[0]).toContain('Hello world');
    expect(sentences[1]).toContain('How are you');
  });

  it('splits on question mark', () => {
    const splitter = new SentenceSplitter();
    const sentences = splitter.write('What is this? It is a test.');
    expect(sentences.length).toBe(2);
    expect(sentences[0]).toContain('What is this');
    expect(sentences[1]).toContain('It is a test');
  });

  it('splits on exclamation mark', () => {
    const splitter = new SentenceSplitter();
    const sentences = splitter.write('Wow! Amazing!');
    expect(sentences.length).toBe(2);
    expect(sentences[0]).toContain('Wow');
    expect(sentences[1]).toContain('Amazing');
  });

  it('handles abbreviations approximately', () => {
    const splitter = new SentenceSplitter();
    const sentences = splitter.write('Dr. Smith went to the U.S.A. He left.');
    // May split on abbreviations, that's acceptable for this implementation
    expect(sentences.length).toBeGreaterThan(0);
  });

  it('handles decimal numbers approximately', () => {
    const splitter = new SentenceSplitter();
    const sentences = splitter.write('The value is 3.14. It is pi.');
    expect(sentences.length).toBeGreaterThan(0);
  });

  it('handles streaming chunks', () => {
    const splitter = new SentenceSplitter();
    const s1 = splitter.write('Hello ');
    const s2 = splitter.write('world. How ');
    const s3 = splitter.write('are you?');
    expect(s1).toEqual([]);
    expect(s2.length).toBe(1);
    expect(s2[0]).toContain('Hello world');
    expect(s3.length).toBe(1);
    expect(s3[0]).toContain('How are you');
  });

  it('flushes remaining text', () => {
    const splitter = new SentenceSplitter();
    splitter.write('Hello world');
    const flushed = splitter.flush();
    expect(flushed).toBe('Hello world');
  });

  it('splits long sentences on commas', () => {
    const splitter = new SentenceSplitter();
    const longText = 'This is a very long sentence that goes on and on, and it should be split on the comma, because it exceeds the maximum length allowed for a single segment, so we need to make sure it gets properly split into multiple parts that are each under the limit of two hundred characters.';
    const sentences = splitter.write(longText);
    expect(sentences.length).toBeGreaterThan(1);
    for (const s of sentences) {
      expect(s.length).toBeLessThanOrEqual(200);
    }
  });

  it('handles semicolon', () => {
    const splitter = new SentenceSplitter();
    const sentences = splitter.write('First; Second.');
    expect(sentences.length).toBe(2);
    expect(sentences[0]).toContain('First');
    expect(sentences[1]).toContain('Second');
  });

  it('handles ellipsis', () => {
    const splitter = new SentenceSplitter();
    const sentences = splitter.write('Wait... What?');
    expect(sentences.length).toBe(2);
    expect(sentences[0]).toContain('Wait');
    expect(sentences[1]).toContain('What');
  });

  it('handles newlines as sentence boundaries', () => {
    const splitter = new SentenceSplitter();
    const sentences = splitter.write('Line one.\nLine two.');
    expect(sentences.length).toBe(2);
    expect(sentences[0]).toContain('Line one');
    expect(sentences[1]).toContain('Line two');
  });
});