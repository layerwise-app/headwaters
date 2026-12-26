<a href="https://layerwise.app"><img src="https://layerwise.app/powered-by.png" alt="Powered by Layerwise" width="174" height="28"></a>

# Headwaters

A family tree drawn as a river, for relatives who fill in the gaps together.

Every person is a stream. Time runs down. When 2 people have children, their streams join and the river goes on. Width shows how many descendants there are, color shows where people lived, and a parent nobody knows is a dashed dry bed that asks to be filled.

- **Follow the water.** Choose a person, and everyone but their ancestors and descendants turns pale. Choose 2 people, and the app traces the way between them and says it in words.
- **The year line.** Drag it across time to see who was alive, how old they were, and where they lived.
- **Take it to the reunion.** Print 1 large poster or ordinary sheets that are taped together, with only the people you choose.
- **Ask.** Make a private page with 3 to 5 questions for 1 relative. They need no account, and their answers wait for approval.

It works in the browser without an account. An account adds saving, sharing, and relatives, and keeps the family that was already in the browser.

## Commands

```bash
pnpm install
pnpm dev            # start the app
pnpm check-types
pnpm lint
pnpm test
pnpm build
pnpm db:generate --name <what_changed>   # after editing src/db/schema.ts
pnpm db:migrate     # apply migrations to the local database
```

## Change the app

The name, colors, fonts, limits, and which parts are on all live in [`src/config.ts`](src/config.ts). Turn a feature off there and its buttons, pages, and server calls go away.

The interface uses the same colors as tokens in `src/styles/design-system.css`. When you change a map color, change it in both files: posters and emails can't read CSS.

| Folder | What it holds |
| --- | --- |
| `src/domain` | The rules, with no browser or server in them: dates, relationships, privacy, the river's layout, GEDCOM, and undo |
| `src/app` | The river, panels, and forms |
| `src/server` | Database access. Every function checks the role of the person asking |
| `src/sample` | The sample family |
| `src/routes` | Pages |
| `tests` | Tests for the rules |

## Change the sample family

The Varga-Bell family is fictional, and it lives in plain files in `src/sample`. Save a file and the river redraws. If an id is misspelled, the app stops and names the file and the id.

### Replace a person

Open `src/sample/people.json` and find the person. This is Vernon Bell:

```json
{"id": "vernon-bell", "given": "Vernon", "surname": "Bell", "sex": "male", "born": "1929 @ Vesper, West Virginia", "died": "2015 @ Oakland, California", "parents": ["clarence-bell", "lucille-tate"], "events": ["residence: 1949 @ Oakland, California", "occupation: 1949 @ Oakland, California -- Sleeping car porter"]}
```

Change `given`, `surname`, and the rest as you like. Keep the `id`, because parents, unions, stories, and photos point to it. Stories and captions also mention people by name in their text, so search `src/sample` for the old name.

| Field | What to write |
| --- | --- |
| `born`, `died` | `date @ place # source-id -- note`. Only the date is needed. Use a list when sources disagree: `["1893 # parish-register", "1895 # marriage-paper"]` |
| `parents`, `adoptedBy`, `stepParents` | Lists of ids |
| `native` | The name in its own order and alphabet |
| `birthSurname`, `nickname`, `note` | Plain text |
| `events` | Lines such as `"residence: 1935 @ Cleveland, Ohio -- Came to train as a nurse"`. Kinds: residence, immigration, occupation, military, education, baptism, burial, other |
| `shown` | `true` shows a living person to everyone. Without it they appear only as "Living" |

Dates can be as uncertain as in life: `about 1890`, `before 1912`, `after 1938`, `between 1901 and 1904`, `spring 1945`, `May 14, 1926`.

### Replace a story

Each file in `src/sample/stories` is 1 story. Edit the text, or add a new `.md` file:

```md
---
title: The butter
teller: Peg Varga-Bell
date: December 6, 1917
people: dorothy-corkum maisie-rudge
---

The story, in as many paragraphs as it needs.
```

### Other files

- `unions.json`: who was together, when, and how it ended.
- `places.json`: places with the `region` that gives them a color.
- `sources.json`: where facts come from.
- `photos.json`: photos with alt text and the people in them. The 2 numbers after a person are where their face is, from 0 to 1 across and down. Put 2 files in `public/sample`: `name.webp`, up to 1,000 px wide, and `name-small.webp`, the same picture 360 px on its longer side.

The tests check the number of people and stories in the sample. Change those numbers in `tests/family.test.ts` when you add or remove any.

## Who can see what

- **Keeper** does everything, **relative** adds and changes, **reader** looks.
- An invitation works once and expires in 7 days. A reader link has a 128-bit random token, can be turned off, and isn't indexed.
- A person counts as living when no death is recorded and they would be under 110. Readers and reader links see them only as "Living". The server removes the details before anything is sent, so they aren't in the page source, an export, a poster, or a link preview. The keeper can turn a person on.
- Every change keeps who, when, and what was there before, and can be undone. When 2 relatives change the same detail, the second one sees both versions and decides.
- Emails (address codes, password resets, invitations, and questions) are counted in the database, at most 60 a day in total. Your Layerwise plan may allow fewer. When an email can't be sent, the page says so and gives the link to copy.
- Photos are resized in the browser, which also removes their location data, and stay private to the family.

## Design

Hand-made river maps of the 1940s: 5 flat colors on white paper, thin black lines, and small lettering that follows the water. 1 map serif for the river and titles, 1 plain sans for the interface. No rounded corners, shadows, or gradients.

| Font | Used for | License |
| --- | --- | --- |
| [Old Standard TT](https://github.com/google/fonts/tree/main/ofl/oldstandardtt) by Alexey Kryukov | Names on the river, titles | SIL Open Font License 1.1 |
| [Libre Franklin](https://github.com/impallari/Libre-Franklin) by Impallari Type | Interface | SIL Open Font License 1.1 |

Both are served from the app itself, through the Fontsource packages.

## Photos

The people in these photos have no connection to the fictional Varga-Bell family. All photos were cropped, and most were lightly retouched for tone.

| File | Source | Author | License |
| --- | --- | --- | --- |
| `amos-1908` | [Studio portraits on 1 glass plate](https://commons.wikimedia.org/wiki/File:No_known_title,_Hugh_Mangum,_is_pictured_in_the_top_row,_first_image_on_left,_circa_1890_to_circa_1922.jpg) | Hugh Mangum | Public domain |
| `hattie-1897` | [Studio portraits on 1 glass plate](https://commons.wikimedia.org/wiki/File:No_known_title,_Hugh_Mangum,_is_pictured_in_the_top_row,_first_image_on_left,_circa_1890_to_circa_1922.jpg) | Hugh Mangum | Public domain |
| `lottie-1897` | [Studio portraits on 1 glass plate](https://commons.wikimedia.org/wiki/File:No_known_title,_Hugh_Mangum,_is_pictured_in_the_top_row,_first_image_on_left,_circa_1890_to_circa_1922.jpg) | Hugh Mangum | Public domain |
| `maisie-1886` | [Unidentified woman, December 22, 1886](https://commons.wikimedia.org/wiki/File:PhC_19_Unidentified_woman_%2819391946018%29.jpg) | Swift Photo Studio, State Archives of North Carolina | No known restrictions |
| `mike-1938` | [Coal miner, Capels, West Virginia, September 1938](https://commons.wikimedia.org/wiki/File:Coal_miner_%28Polish%29._Capels,_West_Virginia.jpg) | Marion Post Wolcott | Public domain |
| `landing-1938` | [Ca 20150308 (16730711356)](https://commons.wikimedia.org/wiki/File:Ca_20150308_%2816730711356%29.jpg) | Costică Acsinte, Costică Acsinte Archive | No known restrictions |
| `erzsebet-1945` | [Ca 20140116 (11986809255)](https://commons.wikimedia.org/wiki/File:Ca_20140116_%2811986809255%29.jpg) | Costică Acsinte, Costică Acsinte Archive | Public domain |
| `karoly-1937` | [Ca 20150210 (16491983431)](https://commons.wikimedia.org/wiki/File:Ca_20150210_%2816491983431%29.jpg) | Costică Acsinte, Costică Acsinte Archive | No known restrictions |
| `jozef-1940` | [CA 20131224 (11529291863)](https://commons.wikimedia.org/wiki/File:CA_20131224_%2811529291863%29.jpg) | Costică Acsinte, Costică Acsinte Archive | Public domain |
| `steve-1938` | [CA 20131211 (11326893253)](https://commons.wikimedia.org/wiki/File:CA_20131211_%2811326893253%29.jpg) | Costică Acsinte, Costică Acsinte Archive | Public domain |
| `margit-1938` | [Ca 20150120 (16321270372)](https://commons.wikimedia.org/wiki/File:Ca_20150120_%2816321270372%29.jpg) | Costică Acsinte, Costică Acsinte Archive | No known restrictions |
| `helen-1943` | [Ca 20150102 (16170875455)](https://commons.wikimedia.org/wiki/File:Ca_20150102_%2816170875455%29.jpg) | Costică Acsinte, Costică Acsinte Archive | No known restrictions |
| `dot-1935` | [CA 20131211 (11326755805)](https://commons.wikimedia.org/wiki/File:CA_20131211_%2811326755805%29.jpg) | Costică Acsinte, Costică Acsinte Archive | Public domain |
| `rose-1932` | [CA 20131127 (11102302205)](https://commons.wikimedia.org/wiki/File:CA_20131127_%2811102302205%29.jpg) | Costică Acsinte, Costică Acsinte Archive | Public domain |
| `bela-postcard` | [CA 20131203 (11193144816)](https://commons.wikimedia.org/wiki/File:CA_20131203_%2811193144816%29.jpg) | Costică Acsinte, Costică Acsinte Archive | Public domain |
| `gloria-1973` | [A Black woman, Chicago, July 1973, NARA 556151](https://commons.wikimedia.org/wiki/File:A_black_woman,_Chicago._-_NARA_-_556151.jpg) | John H. White, Documerica | Public domain |
| `yvonne-1973` | [Young woman, Chicago, August 1973, NARA 556134](https://commons.wikimedia.org/wiki/File:YOUNG_WOMAN_SOLICITING_FUNDS_FOR_A_CHICAGO_ORGANIZATION_IN_A_SHOPPING_CENTER_PARKING_LOT._SHE_IS_ONE_OF_THE_NEARLY..._-_NARA_-_556134.jpg) | John H. White, Documerica | Public domain |
| `selfie-2016` | [Selfie With Grandma](https://www.shopify.com/stock-photos/photos/selfie-with-grandma) | Shopify Photos | Burst |
| `table-2016` | [Helping Senior On Computer](https://www.shopify.com/stock-photos/photos/helping-senior-on-computer) | Shopify Photos | Burst |
| `clara-park-2025` | [Mom And Son Having Fun](https://www.shopify.com/stock-photos/photos/mom-and-son-having-fun) | Shopify Photos | Burst |
| `sofa-2023` | [Young & Old Using Technology](https://www.shopify.com/stock-photos/photos/young-old-using-technology) | Shopify Photos | Burst |
| `theo-2023` | [Cute Kid On Steps](https://www.shopify.com/stock-photos/photos/cute-kid-on-steps) | Shopify Partners | CC0 |
| `wren-near-2023` | [Girl In Power Pose](https://www.shopify.com/stock-photos/photos/girl-in-power-pose) | Shopify Partners | Burst |
| `andre-2023` | [Store Owner In His Store](https://www.shopify.com/stock-photos/photos/portrait-of-store-owner-in-his-store) | Matthew Henry | Burst |

"No known restrictions" is the wording the archive uses on Wikimedia Commons. The [Burst license](https://www.shopify.com/stock-photos/licenses/shopify-some-rights-reserved) allows copying, changing, and sharing, also commercially, but not selling the photos themselves.
