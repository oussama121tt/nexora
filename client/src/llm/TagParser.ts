export type TagEvent = 
  | { type: 'text'; value: string }
  | { type: 'tag'; kind: 'emotion' | 'gesture'; value: string; charIndex: number };

import gestureCatalog from '../avatar/gestures.vrm1.json';

const VALID_EMOTIONS = ['happy', 'sad', 'angry', 'surprised', 'relaxed', 'neutral'];
// Anciens gestes + les 102 balises du catalogue VRM 1.0 (tuteur_v2).
// 'none' = aucun geste (ignoré en aval). Inconnu = ignoré silencieusement.
const VALID_GESTURES = ['wave', 'nod', 'shake_head', 'think', 'point', 'shrug', 'none',
  ...(gestureCatalog as Array<{ balise: string }>).map((e) => e.balise)];

export class TagParser {
  private buffer = '';
  private cleanText = '';
  private charIndex = 0;
  private state: 'text' | 'tag_start' | 'tag_type' | 'tag_value' = 'text';
  private pendingTagType: 'emotion' | 'gesture' | null = null;
  private pendingTagValue = '';
  private textBuffer = '';
  private potentialTagBuffer = '';
  // SYNC.4 — balise entre accents graves (`[emotion:happy]`, constaté avec qwen2.5:7b) : l'accent ouvrant
  // (en début de texte ou après une espace) et son pendant fermant sont retirés, sinon « `` » s'affiche et est lu.
  private openingBacktickStripped = false;
  private skipClosingBacktick = false;

  /** Retire l'accent grave qui ouvre une balise : seulement s'il suit un début de texte ou une espace. */
  private stripOpeningBacktick(): void {
    if (!this.textBuffer.endsWith('`')) { this.openingBacktickStripped = false; return; }
    const before = (this.cleanText + this.textBuffer.slice(0, -1)).slice(-1);
    this.openingBacktickStripped = before === '' || /\s/.test(before);
    if (this.openingBacktickStripped) this.textBuffer = this.textBuffer.slice(0, -1);
  }

  write(chunk: string): TagEvent[] {
    this.buffer += chunk;
    const events: TagEvent[] = [];
    let i = 0;

    while (i < this.buffer.length) {
      const char = this.buffer[i];

      if (this.state === 'text' && this.skipClosingBacktick) {
        this.skipClosingBacktick = false;
        if (char === '`') { i++; continue; }
      }

      if (this.state === 'text') {
        if (char === '[') {
          // Start potential tag detection
          this.potentialTagBuffer = '[';
          this.state = 'tag_start';
          i++;
        } else {
          this.textBuffer += char;
          i++;
        }
      } else if (this.state === 'tag_start') {
        // We're after '[', check if next chars form "emotion:" or "gesture:"
        this.potentialTagBuffer += char;
        
        // Check if we have enough to determine if it's a valid tag start
        if (this.potentialTagBuffer.length >= 2) {
          const afterBracket = this.potentialTagBuffer.slice(1);
          if (afterBracket.startsWith('emotion:') || afterBracket.startsWith('gesture:')) {
            // Valid tag start detected - flush any pending text first
            this.stripOpeningBacktick();
            if (this.textBuffer.length > 0) {
              events.push({ type: 'text', value: this.textBuffer });
              this.cleanText += this.textBuffer;
              this.charIndex += this.textBuffer.length;
              this.textBuffer = '';
            }
            
            this.state = 'tag_type';
            this.pendingTagType = afterBracket.startsWith('emotion:') ? 'emotion' : 'gesture';
            this.pendingTagValue = '';
            i++;
            continue;
          } else if (this.potentialTagBuffer.length > 10) {
            // Too long to be a valid tag start, treat as regular text
            this.textBuffer += this.potentialTagBuffer;
            this.potentialTagBuffer = '';
            this.state = 'text';
          } else {
            // Need more chars to determine
            i++;
          }
        } else {
          i++;
        }
      } else if (this.state === 'tag_type') {
        // Reading tag value
        if (char === ']') {
          // End of tag
          const isValidEmotion = this.pendingTagType === 'emotion' && VALID_EMOTIONS.includes(this.pendingTagValue);
          const isValidGesture = this.pendingTagType === 'gesture' && VALID_GESTURES.includes(this.pendingTagValue);
          
          if (isValidEmotion || isValidGesture) {
            events.push({
              type: 'tag',
              kind: this.pendingTagType!,
              value: this.pendingTagValue,
              charIndex: this.charIndex
            });
          } else {
            // Invalid tag - silently ignore (don't add to text)
          }
          
          this.state = 'text';
          this.pendingTagType = null;
          this.pendingTagValue = '';
          this.potentialTagBuffer = '';
          this.skipClosingBacktick = this.openingBacktickStripped;
          this.openingBacktickStripped = false;
          i++;
        } else {
          this.pendingTagValue += char;
          this.potentialTagBuffer += char;
          i++;
        }
      }
    }

    this.buffer = this.buffer.slice(i);
    
    // Emit any safe text (when not in middle of potential tag). Un accent grave final est gardé : il peut ouvrir
    // une balise qui arrive dans le morceau suivant (il sera émis au prochain morceau ou par flush()).
    if (this.state === 'text' && this.textBuffer.length > 0) {
      const held = this.textBuffer.endsWith('`') ? 1 : 0;
      const safe = this.textBuffer.slice(0, this.textBuffer.length - held);
      if (safe.length > 0) {
        events.push({ type: 'text', value: safe });
        this.cleanText += safe;
        this.charIndex += safe.length;
      }
      this.textBuffer = this.textBuffer.slice(safe.length);
    }
    
    return events;
  }

  flush(): TagEvent[] {
    const events: TagEvent[] = [];
    
    // If we're in the middle of a potential tag, treat it as text
    if (this.state === 'tag_start' && this.potentialTagBuffer.length > 0) {
      this.textBuffer += this.potentialTagBuffer;
      this.potentialTagBuffer = '';
    }
    
    // If we're in the middle of a tag value, it's incomplete - silently ignore
    if (this.state === 'tag_type') {
      // Don't add incomplete tag to text - just ignore it
      this.pendingTagType = null;
      this.pendingTagValue = '';
      this.potentialTagBuffer = '';
    }
    
    // Flush any remaining text
    if (this.textBuffer.length > 0) {
      events.push({ type: 'text', value: this.textBuffer });
      this.cleanText += this.textBuffer;
      this.charIndex += this.textBuffer.length;
      this.textBuffer = '';
    }
    
    this.buffer = '';
    this.state = 'text';
    this.potentialTagBuffer = '';
    this.openingBacktickStripped = false;
    this.skipClosingBacktick = false;

    return events;
  }

  getCleanText(): string {
    return this.cleanText;
  }
}