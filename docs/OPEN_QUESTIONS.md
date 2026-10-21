# Open questions (for Aditya)

Resolved 13.10.26: the circulation placeholder was dropped; the Ultima pairing is now a choice (1:1 or 2:1, per your
sketch); Aqua 4 269 was removed; S1 covers Ultima 350, Aqua 4 261 and Aqua 8 418 under catalogue names; Aura is not
plotted yet.

## Open from S1
1. **Cabinet gap 1.2 m.** I raised the cabinet-to-cabinet gap from validate.py's 0.6 m to 1.2 m, to match the Aqua 4
   manual (≥ 1200 mm maintenance side) and your aqua_ci_6x261 example. Is that right?
2. **Aqua 8 (800 V) grid connection.** Each cabinet group has an AC combiner. All the groups feed the shared step-up
   transformer(s), which use the same ≤ 17.5 MW per transformer limit. Is that the intended connection?
3. **Cabinets per LT panel / AC combiner** defaults to 6, as in the aqua_ci_6x261 example, and can be edited. Is there a standard number?
4. **Container crane access.** Roads run in front of each row, on the transformer/PCS side, so a crane reaches the
   containers over the PCS (about 10 m). Do you prefer a road along the long side of the containers?
5. **Last PCS in 2:1.** With an odd container count, the last PCS feeds one container. Keep it, or round up to an even count?
6. **Aqua 8 418 is not in the skill's products.json yet.** It lives in the Site Designer's `catalog.ts` (EXTRA), cited to
   the AQUA Series datasheet. Should I add it to the skill too?
7. **RE STACK preset.** Is it still useful as a comparison, or should it be dropped?
8. **Transformer factor vs the 7-PCS limit.** At 1.25 × MW, 7 PCS (17.5 MW) needs a 21.9 MVA transformer, while you
   described the limit as roughly 17.5 MVA. Should the cap be 7 PCS (giving up to 21.9 MVA) or 17.5 MVA
   (giving 5 PCS at 1.25×)? The defaults are 1.25 and 7 PCS, and both are editable in the Layout panel.
9. **Standard ratings.** Ratings are rounded up to 0.1 MVA (for example 12.5 or 15.7 MVA). Should they snap to standard
   sizes instead (10 / 12.5 / 16 / 20 MVA)?
