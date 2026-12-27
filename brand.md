# Brand notes

Read by the Instagram carousel skill before it writes or renders slides.

- Brand: Boxing Muscle, Petros's boxing and fitness brand. Site: boxingmuscle.com
- Audiences: lose fat and get lean, build a fighter's body, learn boxing from
  scratch. Pick one per carousel.
- Voice: direct, tough love, short sentences, no filler.
- Instagram handle: @boxingmuscleofficial
- Avatar or logo file: [ADD IMAGE PATH]

## Carousel theme

```json
{"preset": "editorial", "mode": "dark", "headline_font": "sans",
 "accent": "#E8001D", "name": "Boxing Muscle", "handle": "@boxingmuscleofficial"}
```

## Must not say

- No invented results, testimonials or statistics.
- No guaranteed body results, medical claims or body shaming.
- Technique and injury advice is checked by Petros before posting.

## Carousel workflow

1. `ig-carousel-planner` plans the slides and writes the text and caption.
2. `ig-humanizer` cleans the text and audits it.
3. `instagram-carousel-skill` renders the approved text as 1080x1350 slides,
   using the theme above.

Keep to 10 slides or fewer. Nothing is posted without approval.
