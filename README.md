# Mumbai Local Mitra

A free Mumbai suburban train companion — no app install, no ads. Works on the Western, Central, and Harbour lines.

**Features:**
- Next train lookup, Churchgate/CSMT to any station
- A-to-B interchange route planner (finds the right line change automatically)
- Fare calculator (ticket + monthly pass)
- Platform number per train
- Station platform guide ("which platform usually serves which direction")
- Hindi, Marathi, and English

Install it to your home screen like a real app — it works offline once loaded.

## Running locally

This is a plain static site - no build step. Serve the folder with any static file server, e.g.:

```
python -m http.server 8000
```

Then open `http://localhost:8000`.

## Data sourcing

See `../data/SOURCING_STATUS.md` in the parent project for how the timetable, fare, and platform data was sourced and validated.
