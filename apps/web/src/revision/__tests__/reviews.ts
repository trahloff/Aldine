/** Invented reviews of invented papers, one per form journals and people use. */
export interface Sample {
  name: string;
  text: string;
  /** Per group: its name, and the first words of every point. */
  expect: Array<{ name: string; points: string[]; headings?: string[] }>;
}

export const SAMPLES: Sample[] = [
  {
    name: 'Elsevier: name and text on one line, wrapped at 72',
    text: `Dear Dr Example,

Reviewers have now commented on your paper. You will see that they are
advising that you revise your manuscript.

Reviewer #1: The manuscript describes a drift correction for tide gauges
in small harbours. It reads well, but I have some concerns.

1. The sampling interval is not stated. Please add it to Section 2, and
explain why it was chosen.
2. In Fig. 3 the axis labels are missing, and the caption refers to Fig.
4. That must be a mistake.
3. The claim that errors stay below 5% needs a reference.

Reviewer #2: This is a useful paper.

1) Why was the winter of the second year left out?
2) Please discuss the cost of the sensors.`,
    expect: [
      { name: 'Editor', points: [] },
      { name: 'Reviewer 1', points: ['1. The sampling', '2. In Fig. 3', '3. The claim'] },
      { name: 'Reviewer 2', points: ['1) Why was', '2) Please discuss'] },
    ],
  },
  {
    name: 'Major and minor, numbering starts again',
    text: `Reviewer 1

The authors model bicycle traffic on bridges.

Major comments

1. The model has more parameters than data points.

A cross-validation would help here.

2. No baseline is given.

Minor comments

1. Typo in line 40: "brigde".
2. Table 2 is hard to read.

Reviewer 2

Major:
1. The method is not new.
Minor:
1. Use SI units.`,
    expect: [
      { name: 'Reviewer 1', points: ['1. The model', '2. No baseline', '1. Typo in', '2. Table 2'], headings: ['Major comments', 'Minor comments'] },
      { name: 'Reviewer 2', points: ['1. The method', '1. Use SI'], headings: ['Major:', 'Minor:'] },
    ],
  },
  {
    name: 'Comment 1. / Comment 2.',
    text: `Referee: 1

Comments to the Author

Comment 1. The abstract promises a proof that the paper does not give.

Comment 2. Lemma 4 uses compactness, which was not assumed.

Referee: 2

Comments to the Author

Comment 1: Please compare with a greedy strategy.`,
    expect: [
      { name: 'Referee 1', points: ['Comment 1. The', 'Comment 2. Lemma'], headings: ['Comments to the Author'] },
      { name: 'Referee 2', points: ['Comment 1: Please'], headings: ['Comments to the Author'] },
    ],
  },
  {
    name: 'R1 / R2, points R1.1',
    text: `R1

R1.1: Which version of the sensor was used?
R1.2: The error bars in Figure 5 are missing.

R2:

R2.1 Please share the code.

R2.2 Shorten the introduction.`,
    expect: [
      { name: 'Reviewer 1', points: ['R1.1: Which', 'R1.2: The'] },
      { name: 'Reviewer 2', points: ['R2.1 Please', 'R2.2 Shorten'] },
    ],
  },
  {
    name: 'paragraphs without numbers, lines as long as the paragraph',
    text: `Reviewer A:

The paper studies how moss grows on north-facing roofs over eleven years and is written in clear language that a broad audience will be able to follow.

It is not clear to me how the roofs were selected. If owners volunteered, the sample is biased and the main result may not hold for the whole town.

The statistics section uses a t-test although the data are paired. Please repeat the analysis with a paired test.

Reviewer B:

I have only one question: was the rainfall measured on site?`,
    expect: [
      { name: 'Reviewer A', points: ['The paper studies', 'It is not', 'The statistics section'] },
      { name: 'Reviewer B', points: ['I have only'] },
    ],
  },
  {
    name: 'conference form: summary, strengths, weaknesses with bullets, questions',
    text: `Review 1

**Summary**
The paper proposes a cache for map tiles. It is evaluated on two city maps.

**Strengths**
- Simple idea
- Good figures

**Weaknesses**
- No comparison with a plain LRU cache.
- The second map is tiny,
  so the gain there means little.

**Questions**
1. What happens when the disk is full?
2. Is the code public?`,
    expect: [
      { name: 'Review 1', points: ['- No comparison', '- The second', '1. What happens', '2. Is the'], headings: ['**Summary**', '**Strengths**', '**Weaknesses**', '**Questions**'] },
    ],
  },
  {
    name: 'associate editor and reviewers, points in brackets, quoted mail',
    text: `> Associate Editor
> Comments to the Author:
> (1) Please shorten the paper to 12 pages.
> (2) Answer both reviewers in full.
>
> Reviewer #1
> (1) The paper needs a table of symbols.
> (2) Equation (7) does not follow from
> (6). Please check.`,
    expect: [
      { name: 'Associate editor', points: ['(1) Please shorten', '(2) Answer both'], headings: ['Comments to the Author:'] },
      { name: 'Reviewer 1', points: ['(1) The paper', '(2) Equation (7)'] },
    ],
  },
  {
    name: 'German',
    text: `Gutachter 1

Hauptkritikpunkte

1. Die Stichprobe ist zu klein.
2. Die Aussage „immer besser“ ist nicht belegt.

Kleinere Anmerkungen

1. S. 4: „dass“ statt „das“.

Gutachterin 2

Die Arbeit ist gut lesbar und das Thema ist relevant für kleine Gemeinden, die ihre Brunnen selbst überwachen wollen.

Unklar bleibt, wie die Messwerte geglättet wurden. Bitte ergänzen Sie den Filter und seine Parameter im Methodenteil.`,
    expect: [
      { name: 'Gutachter 1', points: ['1. Die Stichprobe', '2. Die Aussage', '1. S. 4:'], headings: ['Hauptkritikpunkte', 'Kleinere Anmerkungen'] },
      { name: 'Gutachterin 2', points: ['Die Arbeit ist', 'Unklar bleibt, wie'] },
    ],
  },
  {
    name: 'French with a list inside a point',
    text: `Rapporteur 1

1) L'introduction est trop longue.
2) Il manque trois références :
   a) sur les marées,
   b) sur les capteurs,
   c) sur la dérive.
3) La figure 2 est illisible.`,
    expect: [{ name: 'Rapporteur 1', points: ["1) L'introduction est", '2) Il manque', '3) La figure'] }],
  },
  {
    name: 'Chinese',
    text: `审稿人1

1、样本量太小。请说明理由。
2、图3的坐标轴没有单位。

审稿人2

（1）请补充对比实验。
（2）语言需要润色。`,
    expect: [
      { name: '审稿人 1', points: ['1、样本量太小。请说明理由。', '2、图3的坐标轴没有单位。'] },
      { name: '审稿人 2', points: ['（1）请补充对比实验。', '（2）语言需要润色。'] },
    ],
  },
  {
    name: 'no reviewer named, bullets with an introduction',
    text: `I enjoyed this paper about paper boats. Some remarks:

• The hull shape is described twice.
• What glue was used?
• "Unsinkable" is too strong a word.`,
    expect: [{ name: 'Reviewer 1', points: ['• The hull', '• What glue', '• "Unsinkable" is'] }],
  },
  {
    name: 'numbering runs on, a number at a line start is no point',
    text: `Reviewer 1:

General comments:

1. The data set was recorded in two harbours, and the results of the second
one are only given for the summer. The mean of the residuals was reported as
2. That is much larger than in the first harbour, and nobody explains why.

Specific comments:

2. Page 3: define "slack water".
3. Page 5: the units are wrong.`,
    expect: [{ name: 'Reviewer 1', points: ['1. The data', '2. Page 3:', '3. Page 5:'], headings: ['General comments:', 'Specific comments:'] }],
  },
  {
    name: 'LaTeX, code and odd signs in the text',
    text: `Reviewer 3 (Remarks to the Author):

#1 The term $\\sigma^2_{x$ in Eq. (3) is undefined, and 50% & more of the "cases" use {braces.
#2 Run the script with --all --seed=1 and report C:\\data\\new_file~1.
#3 Is α ≤ β? Reviewer 1 is right that <<this>> matters.`,
    expect: [{ name: 'Reviewer 3', points: ['#1 The term', '#2 Run the', '#3 Is α'] }],
  },
  {
    name: 'a single reviewer who writes one paragraph',
    text: 'The paper is fine, but please proofread it once more.',
    expect: [{ name: 'Reviewer 1', points: ['The paper is'] }],
  },
  {
    name: 'questions Q1 and Q2 under headings with rules',
    text: `==========
Reviewer 2
==========

Q1. How long did one run take?

Q2. Could the effect come from
temperature alone?

----------
Editor
----------

Please keep to the page limit.`,
    expect: [
      { name: 'Reviewer 2', points: ['Q1. How long', 'Q2. Could the'] },
      { name: 'Editor', points: ['Please keep to'] },
    ],
  },
  {
    name: "publisher system: requests numbered in a sentence, a postscript, REVIEWER REPORT 1",
    text: `Dear Dr Quillfeather,

Manuscript GLASS-88-1203: "Why old window panes sag less than people think"

I have now received two reports on your manuscript. Both referees are positive, and I am pleased to say that the paper can be accepted after minor revision. Before that can happen, there are a few things we need from you: (1) an ethics statement, even if none was required; (2) the raw thickness data in a public repository, with a DOI; and (3) a shorter title, ours are limited to 90 characters.

In addition, Figure 4 appears to be taken from a book. You must obtain permission from the publisher or redraw it.

The keywords are fine as they are.

To submit your revision, log in to https://submit.example/glass and click "Submit revised version". The deadline is 14 March.

Yours sincerely,
Prof. Odalys Brightwater
Editor-in-Chief

P.S. Please also add your ORCID iD to the title page.

REVIEWER REPORT 1

A nice study. The measurements are careful and I learned something. Two remarks. The calliper was calibrated at 20 degrees but used outdoors in January; the authors should estimate the error this causes. Also, the sentence on medieval glaziers is a myth and must go.

I look forward to seeing this in print.

REVIEWER REPORT 2

Minor comments:
- p. 3: "viscious" -> "viscous"
- p. 7: which glass composition?
- Table 1 lacks units

This message was generated automatically. Replies to this address are not read.`,
    expect: [
      { name: "Editor", points: ["(1) an ethics", "(2) the raw", "(3) a shorter", "In addition, Figure 4", "P.S. Please also"] },
      { name: "Reviewer 1", points: ["A nice study.", "I look forward"] },
      { name: "Reviewer 2", points: ["- p. 3:", "- p. 7:", "- Table 1"] },
    ],
  },
  {
    name: "wrapped mail with its head, requests as first, second, finally",
    text: `From: "Journal of Invented Acoustics" <noreply@jia.example>
Sent: Tuesday
Subject: JIA-D-26-00031 - Revision required

CC: 

Dear Ms Ferrow,

Your paper on the sound of closing library doors has been seen by one
expert. In light of the report I can not accept it in its present form,
but I am willing to look at a new version.

First, your paper has 11,400 words. Our limit is 8,000. Second, all
recordings have to be deposited before we can go on. Finally, one of the
co-authors has not confirmed the submission.

I would also like you to take the reviewer's third point very seriously,
because it concerns the main claim.

Kind regards
Tamsin Orrery, Handling Editor

Reviewer #1:

The topic is original. Congratulations on a paper that made me smile. I have
three concerns.

First, the microphone stood 30 cm from the door in some libraries and two
metres in others. Sound pressure falls with distance, so the numbers cannot be
compared. The authors need to correct for this or leave these libraries out.
Second, loudness was rated by the librarians themselves. Were they paid? Did
they know the hypothesis? Third, "annoyance" is measured with one question.
A single item is not a scale.

The English is good. The reference list has errors: Tolliver 2009 is cited but
not listed, and Marsh appears twice.

I wish the authors good luck.`,
    expect: [
      { name: "Editor", points: ["First, your paper", "Second, all recordings", "Finally, one of", "I would also"] },
      { name: "Reviewer 1", points: ["The topic is", "First, the microphone", "The English is", "I wish the"] },
    ],
  },
  {
    name: "conference form with the answer on the line, meta-review as one paragraph",
    text: `Decision: Major revision

Meta-review:
The reviewers agree that the idea of sorting recipes by smell is new. R2 asks for a user study, and I agree with R2. R1's request for more baselines is reasonable but not essential. In the final version, the authors should tone down the claim of "solving dinner". Code release is strongly encouraged.

Reviewer 1
Summary: The paper presents a model that sorts recipes.
Strengths: Fun problem. Clear writing.
Weaknesses: The baselines are from 2015. No significance tests. The data set should be described in more detail.
Questions for the authors: 1) How were smells labelled? 2) What is the inter-rater agreement?
Rating: 5
Confidence: 3

Reviewer 2
Summary: Recipes are embedded and ranked.
Weaknesses: There is no user study. Without one, it is impossible to say whether anybody finds the ranking useful.
Limitations: The authors do not discuss allergies.
Rating: 4`,
    expect: [
      { name: "Editor", points: [] },
      { name: "Meta-review", points: ["The reviewers agree"] },
      { name: "Reviewer 1", points: ["Summary: The paper", "Strengths: Fun problem.", "Weaknesses: The baselines", "Questions for the", "Rating: 5", "Confidence: 3"] },
      { name: "Reviewer 2", points: ["Summary: Recipes are", "Weaknesses: There is", "Limitations: The authors", "Rating: 4"] },
    ],
  },
  {
    name: "German editor and reviewers, an automatic footer",
    text: `Sehr geehrte Frau Dr. Sandkorn,

vielen Dank für Ihr Manuskript über die Wanderung von Kieselsteinen in Vorgärten. Die Gutachten liegen nun vor. Bitte kürzen Sie die Zusammenfassung auf 150 Wörter. Außerdem fehlt eine Erklärung zu Interessenkonflikten. Wir bitten Sie, die überarbeitete Fassung bis zum 1. Mai einzureichen.

Mit freundlichen Grüßen
Dr. Alwin Zierfisch
Schriftleitung

Gutachten 1

Die Arbeit ist originell. Leider wird nicht erklärt, wie die Steine markiert wurden. Das Kapitel zum Frost sollte ganz entfallen. Warum wurden nur Nordlagen untersucht?

Gutachten 2

1. Abbildung 2 ist zu klein.
2. Bitte Einheiten ergänzen.

Diese E-Mail wurde automatisch erstellt. Bitte antworten Sie nicht darauf.`,
    expect: [
      { name: "Editor", points: ["Die Gutachten liegen nun vor. Bitte kürzen", "Außerdem fehlt eine", "Wir bitten Sie,"] },
      { name: "Gutachten 1", points: ["Die Arbeit ist"] },
      { name: "Gutachten 2", points: ["1. Abbildung 2", "2. Bitte Einheiten"] },
    ],
  },
  {
    name: "informal mail with bullets from the editor",
    text: `Hi Bram,

thanks for the kite paper! Reviews are in, see below. Overall positive. A couple of things from my side before I can send it on:

- the abstract mentions 40 flights, the methods 38
- we don't allow footnotes, please move them into the text
- acknowledgements go at the end

No need to rush, end of next month is fine. If anything is unclear just write to me.

Cheers
Ottoline

Rev. 1
Solid work. I'd like the string tension data in an appendix, and the wind rose in Fig. 1 is upside down. Is the kite the same in both years? The discussion rambles.

Rev. 2
Not my field, but it reads well. One question: could the tail matter more than the sail? The authors might want to mention this.
Good luck with it!`,
    expect: [
      { name: "Editor", points: ["- the abstract", "- we don't", "- acknowledgements go"] },
      { name: "Reviewer 1", points: ["Solid work."] },
      { name: "Reviewer 2", points: ["Not my field,", "Good luck with"] },
    ],
  },
];
