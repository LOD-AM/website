---
title: Goals Reached - Identifiers That Outlive My Server
description: A goal I never dared to write down. LOD-AM's records now have persistent identifiers on w3id.org, and it was simpler than I thought.
date: 2026-11-30
topics: ["linked_data", "fair_data", "research_data_management"]
draft: false
---

When I wrote my list of goals back in June, one thing was missing from it. Not because I forgot it, but because I didn’t dare write it down: **persistent identifiers**. I knew that Linked Open Data stands or falls with its IRIs. And I knew that mine were sitting on a domain I pay for once a year, served by [two mini PCs under my desk](/blog/The_infrastructure/). That’s not exactly "persistent".

So I filed it under "problems for people with an institution behind them". Turns out I was wrong.

### The problem

Every find, every analysis, every site in LOD-AM has its own IRI. Until today, those looked like `https://lod-am.net/id/find/…`. Fine, as long as everything stays the way it is. But think a few years ahead:

- the domain lapses (one forgotten renewal is enough),
- the homelab moves, or I move the site somewhere else,
- or LOD-AM ends up in other hands one day.

In each of these cases, every IRI in the data would break. And not only in my data: in every dataset, every paper and every note that ever pointed to one of my records. An identifier you can’t rely on is just a link.

The usual answer is a PID system. DOIs are great, but minting one for every single record is not something a one-person project can just do. For a sandbox like mine, that felt out of reach.

### The simple solution

Then I came across [w3id.org](https://w3id.org/). It’s run by the W3C Permanent Identifier Community Group, and the idea is almost embarrassingly simple: w3id gives you a stable address, and behind it sits nothing but a **redirect** to wherever your data actually lives. If the data moves, you change the redirect. The identifiers stay the same.

And how do you get one? You open a pull request on GitHub. Two small files: a redirect rule and a README naming who is responsible. No fees, no contract, no institution required. My request went in on 27 November, and a few days later it was merged. Since then, `https://w3id.org/lod-am/` belongs to LOD-AM.

### What changed

All LOD-AM records now carry identifiers of the form

```text
https://w3id.org/lod-am/id/<kind>/<uuid>
```

w3id forwards each of them, path for path, to `https://lod-am.net/id/…`, and from there it works as before: a browser gets the page, a machine that asks for Turtle or JSON-LD gets the data. Try it:

```bash
curl -L -H 'Accept: text/turtle' https://w3id.org/lod-am/id/analysis/01de3d13-6299-473f-9cb1-aee0b7e8abe8
```

Two hops, and you have the analysis as Turtle. The old addresses under `lod-am.net/id/` still work, because that’s where the pages are served. But they are no longer the *names* of the records. The names are on w3id now.

I made this switch completely, not just as an alias next to the old IRIs. An alias would have been easier, but the data would still have named `lod-am.net`, so nothing would really have been gained. And the timing was right: only one publication is released so far, so there was hardly anyone to break anything for. The new layers that are coming (more on those soon) will be born with their final identifiers.

Behind the scenes, this touched every part of the chain: the data model and its checks, the pipeline that converts my research database, the triplestore and the website. Every IRI in the released data changed, and nothing else did. The checks now even refuse the old form, so it can’t sneak back in.

### A goal I never formulated

So here it is, the goal I didn’t write down in June: **identifiers that outlive my server.** Check. If `lod-am.net` disappears one day, one redirect changes, and every link to a LOD-AM record keeps working.

As always, if you have thoughts, suggestions, or you know a good reason why I should have done this differently, you know where to find me: **info@lod-am.net** or (if you have a GitHub account) in a **comment** below.
