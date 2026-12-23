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
];
