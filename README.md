# Book Price Finder

A minimal static starter web app for searching book names, showing related book results, and linking out to live retailer searches.

## What works now

- Searches related books through Open Library.
- Looks for public sale prices from Google Books when available, including ISBN-level checks for each result.
- Shows Amazon, AbeBooks, and Bookshop search links for live price checking.
- Runs as a static site, so it can be hosted on GitHub Pages.

## Important limitation

Amazon and most retailers block browser scraping through CORS, bot protection, and terms of service restrictions. A production version should use approved APIs, such as Amazon Product Advertising API, or a small backend service that follows each site terms.

## Run locally

Open `index.html` in a browser, or serve this folder with any static file server.

## Publish to GitHub Pages

1. Create a GitHub repository.
2. Push these files to the repository.
3. In GitHub, open `Settings > Pages`.
4. Choose `Deploy from a branch`.
5. Select the `main` branch and `/root`, then save.

The site will be available at:

`https://YOUR-GITHUB-USERNAME.github.io/YOUR-REPOSITORY-NAME/`

## Next backend step

Add an API endpoint like:

`GET /api/prices?isbn=9780439708180&title=Harry%20Potter`

That endpoint can call approved retailer APIs, normalize results, and return:

```json
{
  "isbn": "9780439708180",
  "prices": [
    {
      "store": "Amazon",
      "price": 12.99,
      "currency": "USD",
      "url": "https://example.com/product"
    }
  ]
}
```
