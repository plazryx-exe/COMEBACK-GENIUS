import type { AppState, BlockCategory, Flashcard, Subject } from './types';

const cards = (id: string, pairs: [string, string][]): Flashcard[] =>
  pairs.map(([front, back], index) => ({ id: `${id}-${index + 1}`, front, back }));

const subject = (id: string, name: string, color: string, pairs: [string, string][]): Subject =>
  ({ id, name, color, cards: cards(id, pairs) });

export const seedSubjects: Subject[] = [
  subject('maths', 'Maths', '#FFB020', [
    ['What is the Pythagorean theorem?', 'a² + b² = c²'], ['Area of a circle?', 'πr²'],
    ['Solve 3x = 21.', 'x = 7'], ['What is a prime number?', 'A number with exactly two positive factors'],
    ['Sum of angles in a triangle?', '180°'], ['Formula for simple interest?', 'PRT / 100'],
    ['What is the slope of y = 2x + 3?', '2'], ['Mean of 2, 4, and 6?', '4'],
    ['Volume of a cube with side a?', 'a³'], ['What is 25% as a fraction?', '1/4'],
    ['Derivative of x²?', '2x'], ['Probability of a fair coin landing heads?', '1/2'],
  ]),
  subject('sst', 'SST', '#CBA57A', [
    ['History: What is a primary source?', 'Firsthand evidence from the period studied'],
    ['History: In which year did India gain independence?', '1947'],
    ['History: What does chronology mean?', 'Events arranged in time order'],
    ['Civics: What is democracy?', 'Government chosen by the people'],
    ['Civics: What is the Constitution?', 'The supreme framework of laws and government'],
    ['Civics: Name the three branches of government.', 'Legislature, executive, and judiciary'],
    ['Geography: What is latitude?', 'Distance north or south of the Equator'],
    ['Geography: What is longitude?', 'Distance east or west of the Prime Meridian'],
    ['Geography: What causes seasons?', 'Earth’s axial tilt during its orbit'],
    ['Economics: What is scarcity?', 'Limited resources relative to human wants'],
    ['Economics: What is opportunity cost?', 'The next best alternative forgone'],
    ['Economics: What is a market?', 'A system where buyers and sellers exchange'],
  ]),
  subject('english', 'English', '#83B5D5', [
    ['What is a noun?', 'A person, place, thing, or idea'], ['What is a verb?', 'A word describing action or state'],
    ['What is an adjective?', 'A word that describes a noun'], ['What is a simile?', 'A comparison using like or as'],
    ['What is a metaphor?', 'A direct comparison without like or as'], ['What is alliteration?', 'Repeated initial consonant sounds'],
    ['What is a synonym?', 'A word with similar meaning'], ['What is an antonym?', 'A word with opposite meaning'],
    ['What is the main idea?', 'The central point of a text'], ['What is a thesis statement?', 'The main claim of an essay'],
    ['What is a pronoun?', 'A word used in place of a noun'], ['What is a conjunction?', 'A word that joins words or clauses'],
  ]),
  subject('hindi', 'Hindi', '#DB9B80', [
    ['संज्ञा किसे कहते हैं?', 'व्यक्ति, स्थान, वस्तु या भाव के नाम को'], ['सर्वनाम किसे कहते हैं?', 'संज्ञा के स्थान पर आने वाले शब्द को'],
    ['क्रिया किसे कहते हैं?', 'काम या अवस्था बताने वाले शब्द को'], ['विशेषण किसे कहते हैं?', 'संज्ञा या सर्वनाम की विशेषता बताने वाले शब्द को'],
    ['विलोम शब्द क्या हैं?', 'विपरीत अर्थ वाले शब्द'], ['पर्यायवाची शब्द क्या हैं?', 'समान अर्थ वाले शब्द'],
    ['लिंग के दो भेद कौन से हैं?', 'पुल्लिंग और स्त्रीलिंग'], ['वचन के दो भेद कौन से हैं?', 'एकवचन और बहुवचन'],
    ['काल के मुख्य भेद कौन से हैं?', 'भूत, वर्तमान और भविष्य'], ['वाक्य क्या है?', 'पूर्ण अर्थ देने वाला शब्द समूह'],
    ['मुहावरा क्या है?', 'विशेष अर्थ देने वाला प्रचलित वाक्यांश'], ['उपसर्ग कहाँ लगता है?', 'शब्द के आरंभ में'],
  ]),
  subject('science', 'Science', '#91CDA8', [
    ['What is photosynthesis?', 'Plants making food using light, water, and carbon dioxide'],
    ['What is the SI unit of force?', 'Newton'], ['What is the basic unit of life?', 'Cell'],
    ['What is an atom?', 'The smallest unit of an element retaining its properties'],
    ['What does a voltmeter measure?', 'Potential difference'], ['What is evaporation?', 'Liquid changing into vapour'],
    ['What is the chemical formula of water?', 'H₂O'], ['What is a food chain?', 'A sequence showing energy transfer between organisms'],
    ['What is an ecosystem?', 'Organisms interacting with their environment'], ['What is gravity?', 'Attraction between masses'],
    ['What is the function of the heart?', 'Pumping blood around the body'], ['What is a renewable resource?', 'A resource replenished naturally'],
  ]),
  subject('computer-science', 'Computer Science', '#A69ADA', [
    ['What is an algorithm?', 'A step-by-step procedure to solve a problem'], ['What is a variable?', 'A named value that can change'],
    ['What is a Boolean?', 'A true or false value'], ['What is a loop?', 'A structure that repeats instructions'],
    ['What is a function?', 'A reusable block of instructions'], ['What is binary?', 'A number system using 0 and 1'],
    ['What is a compiler?', 'A program that translates source code'], ['What is an operating system?', 'Software that manages hardware and applications'],
    ['What is a database?', 'An organized collection of data'], ['What is an IP address?', 'A network address for a device'],
    ['What is encryption?', 'Encoding data so only authorized parties can read it'], ['What is debugging?', 'Finding and fixing errors in a program'],
  ]),
];

const category = (id: string, name: string, entries: [string, string, string?][], enabled = true): BlockCategory => ({
  id, name, enabled,
  items: entries.map(([itemId, itemName, domain]) => ({ id: itemId, name: itemName, domain, kind: 'site', enabled: true })),
});

export const seedCategories: BlockCategory[] = [
  category('social', 'Social', [['instagram', 'Instagram', 'instagram.com'], ['facebook', 'Facebook', 'facebook.com'], ['x', 'X / Twitter', 'x.com'], ['reddit', 'Reddit', 'reddit.com']], false),
  category('video', 'Video', [['youtube-shorts', 'YouTube Shorts'], ['instagram-reels', 'Instagram Reels'], ['tiktok', 'TikTok', 'tiktok.com'], ['twitch', 'Twitch', 'twitch.tv']]),
  category('games', 'Games', [['steam', 'Steam Store', 'store.steampowered.com'], ['epic', 'Epic Games', 'epicgames.com'], ['roblox', 'Roblox', 'roblox.com']]),
  category('chat', 'Chat', [['discord', 'Discord Web', 'discord.com'], ['telegram', 'Telegram Web', 'web.telegram.org'], ['whatsapp', 'WhatsApp Web', 'web.whatsapp.com']]),
  category('news', 'News', [['hackernews', 'Hacker News', 'news.ycombinator.com'], ['sports', 'ESPN', 'espn.com']]),
  category('shopping', 'Shopping', [['amazon', 'Amazon', 'amazon.com'], ['amazon-in', 'Amazon India', 'amazon.in'], ['flipkart', 'Flipkart', 'flipkart.com'], ['ebay', 'eBay', 'ebay.com']]),
  category('custom', 'Custom', [['promise-org', 'Promise.org', 'promise.org']]),
];

export const createInitialState = (): AppState => ({
  commissioned: false,
  subjects: structuredClone(seedSubjects),
  selectedSubjectId: 'maths',
  categories: structuredClone(seedCategories),
  browserSettings: { blockBrowsers: false, hideShorts: true, hideReels: true, youtubeStudyMode: false, hideRecommendations: true, allowedChannels: [] },
  blockedApps: [],
  appBlockEvents: [],
  durationMin: 45,
  strictness: 'LATCH',
  theme: 'auto',
  accent: null,
  density: 'comfortable',
  faceplate: 'graphite',
  sound: false,
  haptics: true,
  reducedMotion: false,
  weeklyCalibration: true,
  emergencyCodeHash: '',
  session: null,
  receipts: [],
  lastBreakAt: null,
});
