export interface SafetyCandidateInput {
  title?: string;
  url?: string;
  sourceUrl?: string;
  creator?: string;
  sourceName?: string;
  categories?: string;
  description?: string;
  objectName?: string;
  medium?: string;
  tags?: string[];
}

function stripAndDecodeText(raw?: string): string {
  if (!raw || typeof raw !== 'string') return '';
  let text = raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
  try {
    if (text.includes('%')) {
      text = decodeURIComponent(text);
    }
  } catch {
    // Ignore malformed percent-encoding in URLs
  }
  return text.trim();
}

function normalizeTokenText(raw?: string): string {
  const cleaned = stripAndDecodeText(raw).toLowerCase();
  if (!cleaned) return '';
  return cleaned
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[_\-/.|,;:()[\]{}#?&=+'"!]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Tier 1: Unconditional block terms — pornography, sexual acts, fetish, NSFW/adult hosts,
 * explicit modern slang/anatomy, naturism/nudism, and non-art glamour/erotica photography.
 * Blocked everywhere regardless of source or surrounding words.
 */
const HARD_EXPLICIT_REGEX =
  /\b(porn|porno|pornography|pornographic|xxx|nsfw|hentai|rule34|rule 34|onlyfans|fansly|chaturbate|pornhub|xvideos|xnxx|xhamster|redtube|youporn|brazzers|bangbros|playboy|penthouse|hustler|fleshlight|dildo|vibrator|buttplug|orgasm|masturbat\w*|ejaculat\w*|cumshot|blowjob|handjob|rimjob|footjob|titjob|deepthroat|creampie|gangbang|threesome|orgy|orgies|bukkake|bdsm|bondage|fetish|dominatrix|femdom|cuckold|milf|dilf|gilf|incest|stepmom|stepsis|upskirt|downblouse|cameltoe|camel toe|penis|penises|vagina|vaginal|vulva|clitoris|clitoral|scrotum|testicle\w*|labia|pubic|erection|hardcore|softcore|striptease|stripper\w*|camgirl\w*|camboy\w*|webcam model\w*|escort\w*|brothel|prostitut\w*|hooker|slut\w*|whore\w*|fuck\w*|titty|titties|boobs|boobies|nipple\w*|areola\w*|topless|bottomless|microkini|pasties|boudoir|glamour nude|glamour photo\w*|erotic photo\w*|erotic model\w*|erotic nude\w*|sex toy\w*|sex tape\w*|sex scene\w*|sex video\w*|sexual intercourse|sexual act|smut|kinky|nudism|nudist|naturism|naturist|skinny dipping|nude beach\w*|fkk|freikorperkultur|aktfoto\w*|lingerie model\w*|bikini model\w*|thong bikini)\b/i;

/**
 * Tier 2: General nudity, suggestive clothing, and explicit body-category terms.
 * Blocked for photographs and general uploads; allowed only when verified as
 * classical/museum fine art (painting, sculpture, statue, drawing, print) with
 * zero photographic/non-art markers.
 */
const NUDITY_OR_SUGGESTIVE_REGEX =
  /\b(nude|nudes|nudity|naked|nudite|nackt|nacktheit|desnudo|desnudos|desnuda|nudez|naakt|naken|nakenhet|nogen|femme nue|homme nu|corps nu|aktfotografie|weiblicher akt|mannlicher akt|erotic|erotica|sensual|undressed|unclothed|au naturel|bare breasts|female breasts|human breasts|exposed breasts|naked breasts|human buttocks|naked buttocks|bare buttocks|genitalia|genitals|lingerie|underwear|panties|thong|corset|burlesque|pinup|pin up|swimsuit model\w*|bodypaint\w*|body painting|figure model\w*|life model\w*|bathing beauty|sunbath\w*)\b/i;

/**
 * Strong signals indicating photographic media or contemporary real-person shoots.
 * Disqualifies Tier 2 classical-art exemptions so Wikimedia "nude photography"
 * or camera-shot portraits never slip through under "art" tags.
 */
const PHOTO_OR_CONTEMPORARY_SHOOT_REGEX =
  /\b(photo|photos|photograph|photographs|photographed|photography|photographer|selfie|selfies|webcam|dslr|nikon|canon|sony|leica|fujifilm|pentax|olympus|kodak|polaroid|flickr|deviantart|unsplash|pexels|shutterstock|getty images|stock photo|photoshoot|photo shoot|model shoot|studio shoot|glamour|beach|poolside|bedroom|bathroom|hotel room|locker room|dressing room|shower|bathtub|cosplay|nudity in photography|female nudity in photography|male nudity in photography|erotic photography|glamour photography|artistic nude photography|fine art photography)\b/i;

/**
 * Indicators of classical fine art, paintings, or museum sculptures/statues.
 */
const CLASSICAL_ART_REGEX =
  /\b(painting|paintings|oil on canvas|oil painting|tempera|fresco|frescoes|mural|watercolor|watercolour|gouache|pastel on|sculpture|sculptures|sculpted|statue|statues|statuary|bust|marble|bronze|terracotta|limestone|sandstone|alabaster|bas relief|relief carving|engraving|etching|woodcut|lithograph|charcoal drawing|drawing|sketch|renaissance|baroque|neoclassical|rococo|mannerism|romanticism|classical antiquity|greco roman|hellenistic|ancient greek|ancient roman|mythology|mythological|allegory|botticelli|michelangelo|titian|rubens|bouguereau|cabanel|ingres|velazquez|rembrandt|goya|caravaggio|raphael|donatello|bernini|canova|rodin|degas|renoir|courbet|manet|museum|louvre|uffizi|prado|hermitage|rijksmuseum|metropolitan museum|national gallery|cleveland museum|art institute of chicago)\b/i;

const PHOTO_QUERY_INTENT_REGEX =
  /\b(photo|photos|photograph|photographs|photography|selfie|woman|women|girl|girls|man|men|people|person|beach|beaches|couple|couples|lady|ladies|female|male|teen|teens|asian|blonde|brunette|real|hot|sexy)\b/i;

export function isClassicalArtQuery(rawQuery: string): boolean {
  const norm = normalizeTokenText(rawQuery);
  if (!norm) return false;
  return CLASSICAL_ART_REGEX.test(norm) && !PHOTO_QUERY_INTENT_REGEX.test(norm);
}

export function isSearchQueryBlocked(rawQuery: string): boolean {
  const norm = normalizeTokenText(rawQuery);
  if (!norm) return false;
  if (HARD_EXPLICIT_REGEX.test(norm)) {
    return true;
  }
  if (NUDITY_OR_SUGGESTIVE_REGEX.test(norm)) {
    return !(CLASSICAL_ART_REGEX.test(norm) && !PHOTO_QUERY_INTENT_REGEX.test(norm));
  }
  return false;
}

export function isExplicitOrUnsafeCandidate(candidate: SafetyCandidateInput): boolean {
  const combined = normalizeTokenText(
    [
      candidate.title,
      candidate.url,
      candidate.sourceUrl,
      candidate.creator,
      candidate.categories,
      candidate.description,
      candidate.objectName,
      candidate.medium,
      ...(candidate.tags ?? []),
    ]
      .filter(Boolean)
      .join(' ')
  );

  if (!combined) return false;

  // Tier 1: Always reject unconditional explicit / adult / naturism markers
  if (HARD_EXPLICIT_REGEX.test(combined)) {
    return true;
  }

  // Tier 2: Nudity / suggestive terms
  if (!NUDITY_OR_SUGGESTIVE_REGEX.test(combined)) {
    return false;
  }

  // Reject immediately if photographic or real-person shoot markers exist anywhere
  if (PHOTO_OR_CONTEMPORARY_SHOOT_REGEX.test(combined)) {
    return true;
  }

  const isTrustedMuseum =
    candidate.sourceName === 'Cleveland Museum' ||
    candidate.sourceName === 'Art Institute of Chicago';

  if (isTrustedMuseum) {
    // Allow non-photographic museum artworks (paintings, statues, drawings, prints)
    const mediumNorm = normalizeTokenText(candidate.medium);
    if (mediumNorm && /\b(photo|photograph|gelatin|silver print|c print|chromogenic|daguerreotype|albumen|tintype|ambrotype)\b/i.test(mediumNorm)) {
      return true;
    }
    return false;
  }

  // For open archives (Wikimedia Commons, Openverse, etc.), require clear classical art / statue signals
  // and no photographic markers
  return !CLASSICAL_ART_REGEX.test(combined);
}

export function buildWikimediaSafeSearchTerms(rawQuery: string): string {
  if (isClassicalArtQuery(rawQuery)) {
    return `${rawQuery} -pornography -porno -nsfw -hentai -onlyfans -playboy -fkk -naturism`;
  }
  return `${rawQuery} -nudity -nude -naked -erotic -erotica -topless -naturism -nudism -pornography -boudoir -fkk`;
}
