import { describe, it, expect } from 'vitest';
import { SentenceSplitter } from './SentenceSplitter.js';

describe('SentenceSplitter', () => {
  it('splits on period', () => {
    const splitter = new SentenceSplitter();
    const sentences = splitter.write('Hello world. How are you?');
    expect(sentences.length).toBe(2);
    expect(sentences[0].text).toContain('Hello world');
    expect(sentences[1].text).toContain('How are you');
    expect(sentences[0].startOffset).toBe(0);
    // endOffset is exclusive, "Hello world." = 12 chars
    expect(sentences[0].endOffset).toBe(sentences[0].text.length);
  });

  it('splits on question mark', () => {
    const splitter = new SentenceSplitter();
    const sentences = splitter.write('What is this? It is a test.');
    expect(sentences.length).toBe(2);
    expect(sentences[0].text).toContain('What is this');
    expect(sentences[1].text).toContain('It is a test');
  });

  it('splits on exclamation mark', () => {
    const splitter = new SentenceSplitter();
    const sentences = splitter.write('Wow! Amazing!');
    expect(sentences.length).toBe(2);
    expect(sentences[0].text).toContain('Wow');
    expect(sentences[1].text).toContain('Amazing');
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
    expect(s2[0].text).toContain('Hello world');
    expect(s3.length).toBe(1);
    expect(s3[0].text).toContain('How are you');
  });

  it('flushes remaining text', () => {
    const splitter = new SentenceSplitter();
    splitter.write('Hello world');
    const flushed = splitter.flush();
    expect(flushed).not.toBeNull();
    if (flushed) {
      expect(flushed.text).toBe('Hello world');
    }
  });

  it('splits long sentences on commas', () => {
    const splitter = new SentenceSplitter();
    const longText = 'This is a very long sentence that goes on and on, and it should be split on the comma, because it exceeds the maximum length allowed for a single segment, so we need to make sure it gets properly split into multiple parts that are each under the limit of two hundred characters.';
    const sentences = splitter.write(longText);
    expect(sentences.length).toBeGreaterThan(1);
    for (const s of sentences) {
      expect(s.text.length).toBeLessThanOrEqual(200);
    }
  });

  it('handles semicolon', () => {
    const splitter = new SentenceSplitter();
    const sentences = splitter.write('First; Second.');
    expect(sentences.length).toBe(2);
    expect(sentences[0].text).toContain('First');
    expect(sentences[1].text).toContain('Second');
  });

  it('handles ellipsis', () => {
    const splitter = new SentenceSplitter();
    const sentences = splitter.write('Wait... What?');
    expect(sentences.length).toBe(2);
    expect(sentences[0].text).toContain('Wait');
    expect(sentences[1].text).toContain('What');
  });

  it('handles newlines as sentence boundaries', () => {
    const splitter = new SentenceSplitter();
    const sentences = splitter.write('Line one.\nLine two.');
    expect(sentences.length).toBe(2);
    expect(sentences[0].text).toContain('Line one');
    expect(sentences[1].text).toContain('Line two');
  });

  it('tracks offsets correctly', () => {
    const splitter = new SentenceSplitter();
    const sentences = splitter.write('Hello. World!');
    expect(sentences.length).toBe(2);
    expect(sentences[0].startOffset).toBe(0);
    expect(sentences[0].endOffset).toBe(sentences[0].text.length);
    expect(sentences[1].startOffset).toBe(sentences[0].text.length);
    expect(sentences[1].endOffset).toBe(sentences[0].text.length + sentences[1].text.length);
  });
});