// Everything about this app that is worth changing lives here: its name,
// colors, fonts, limits, and which parts are on.

export const config = {
  name: 'Headwaters',
  tagline: 'A family tree drawn as a river',
  description: 'Draw your family as a river. Every person is a stream, and relatives fill in the gaps together.',

  /** Hex, because the poster file needs plain colors. */
  colors: {
    /** Flat map colors, given to places in the order a family reached them. */
    regions: ['#dd7f66', '#a6cddc', '#e3b04b', '#8cbd9f', '#ecb0b4'],
    paper: '#ffffff',
    ink: '#15181a',
    /** Everything that steps back while you follow the water. */
    pale: '#f1f3f2',
    paleInk: '#c3c9c7',
    /** The year line and other things to act on. */
    line: '#b5301c'
  },

  fonts: {
    map: "'Old Standard TT', 'Times New Roman', serif",
    interface: "'Libre Franklin Variable', 'Helvetica Neue', Arial, sans-serif"
  },

  limits: {
    /** People, stories, and photos in 1 family. */
    people: 3000,
    stories: 2000,
    photos: 500,
    /** Families 1 account can keep. */
    families: 10,
    photoBytes: 10 * 1024 * 1024,
    /** Photos are resized to fit this many pixels before they leave the device. */
    photoSide: 2000,
    /** Largest GEDCOM file, in bytes. */
    gedcomBytes: 12 * 1024 * 1024,
    /** All emails from this app in 1 day, counted in the database. */
    emailsPerDay: 60,
    emailsPerPersonPerDay: 15,
    invitationDays: 7,
    askQuestions: { min: 3, max: 5 },
    /** Answers 1 private page accepts before it needs a new link. */
    answersPerAsk: 25
  },

  /** Switch a part off and its buttons, pages, and server calls go away. */
  features: {
    accounts: true,
    photos: true,
    stories: true,
    ask: true,
    readerLinks: true,
    gedcom: true,
    poster: true
  }
} as const;

export type Feature = keyof typeof config.features;
