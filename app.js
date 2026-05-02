const form = document.querySelector("#search-form");
const queryInput = document.querySelector("#query");
const results = document.querySelector("#results");
const statusText = document.querySelector("#status");
const clearButton = document.querySelector("#clear-button");
const template = document.querySelector("#book-template");

const RETAILERS = [
  {
    name: "Amazon",
    url: (book) => `https://www.amazon.com/s?k=${encodeURIComponent(searchLabel(book))}`,
  },
  {
    name: "AbeBooks",
    url: (book) => `https://www.abebooks.com/servlet/SearchResults?kn=${encodeURIComponent(searchLabel(book))}`,
  },
  {
    name: "Bookshop",
    url: (book) => `https://bookshop.org/search?keywords=${encodeURIComponent(searchLabel(book))}`,
  },
];

const moneyFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});
const googleSaleCache = new Map();

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const query = queryInput.value.trim();
  if (!query) return;

  clearResults();
  setStatus(`Searching related books for "${query}"...`);
  clearButton.hidden = false;

  try {
    const books = await searchBooks(query);
    renderBooks(books, query);
  } catch (error) {
    console.error(error);
    renderEmpty("Something went wrong while searching. Please try again.");
    setStatus("Search failed.");
  }
});

clearButton.addEventListener("click", () => {
  queryInput.value = "";
  clearResults();
  setStatus("Enter a title to find related books.");
  clearButton.hidden = true;
  queryInput.focus();
});

async function searchBooks(query) {
  const openLibraryUrl = new URL("https://openlibrary.org/search.json");
  openLibraryUrl.searchParams.set("title", query);
  openLibraryUrl.searchParams.set("limit", "12");
  openLibraryUrl.searchParams.set("fields", "key,title,author_name,first_publish_year,isbn,cover_i,edition_count");

  const googleBooksUrl = buildGoogleBooksUrl(`intitle:${query}`, 12);

  const [openLibraryResponse, googleBooksResponse] = await Promise.all([
    fetch(openLibraryUrl),
    fetch(googleBooksUrl),
  ]);

  if (!openLibraryResponse.ok || !googleBooksResponse.ok) {
    throw new Error("Book API request failed");
  }

  const [openLibraryData, googleBooksData] = await Promise.all([
    openLibraryResponse.json(),
    googleBooksResponse.json(),
  ]);

  const googleMatches = new Map(
    (googleBooksData.items || []).map((item) => [
      normalizeTitle(item.volumeInfo?.title || ""),
      item,
    ])
  );

  const books = (openLibraryData.docs || []).map((doc) => {
    const googleBook = googleMatches.get(normalizeTitle(doc.title)) || findLooseGoogleMatch(doc.title, googleBooksData.items || []);
    return {
      title: doc.title,
      authors: doc.author_name || [],
      firstPublishYear: doc.first_publish_year,
      isbn: doc.isbn?.[0],
      isbns: doc.isbn || [],
      coverId: doc.cover_i,
      editionCount: doc.edition_count,
      sale: extractGoogleSale(googleBook),
    };
  });

  return Promise.all(books.map(async (book) => {
    if (book.sale) return book;
    return {
      ...book,
      sale: await findSaleByIsbn(book),
    };
  }));
}

function renderBooks(books, query) {
  clearResults();

  if (!books.length) {
    renderEmpty(`No related books found for "${query}".`);
    setStatus("No results found.");
    return;
  }

  const fragment = document.createDocumentFragment();
  books.forEach((book) => fragment.appendChild(createBookCard(book)));
  results.appendChild(fragment);
  setStatus(`Showing ${books.length} related result${books.length === 1 ? "" : "s"} for "${query}".`);
}

function createBookCard(book) {
  const node = template.content.firstElementChild.cloneNode(true);
  const cover = node.querySelector(".cover");
  const title = node.querySelector(".book-title");
  const meta = node.querySelector(".book-meta");
  const priceList = node.querySelector(".price-list");
  const links = node.querySelector(".links");

  title.textContent = book.title;
  meta.textContent = [
    book.authors.slice(0, 2).join(", ") || "Unknown author",
    book.firstPublishYear ? `First published ${book.firstPublishYear}` : null,
    book.editionCount ? `${book.editionCount} editions` : null,
  ].filter(Boolean).join(" - ");

  cover.src = coverUrl(book.coverId);
  cover.alt = `${book.title} cover`;
  cover.onerror = () => {
    cover.src = fallbackCover(book.title);
  };

  const googlePrice = document.createElement("div");
  googlePrice.className = `price-row${book.sale ? " price-row--available" : ""}`;
  googlePrice.append(createPriceLabel("Google Books", book.sale?.kind || "Public API price"));
  googlePrice.append(createPriceValue(book.sale ? formatSale(book.sale) : "No public price"));
  priceList.appendChild(googlePrice);

  const retailerNote = document.createElement("div");
  retailerNote.className = "price-row";
  retailerNote.append(createPriceLabel("Amazon and stores", "Live retailer pages"));
  retailerNote.append(createPriceValue("Open links"));
  priceList.appendChild(retailerNote);

  RETAILERS.forEach((retailer) => {
    const link = document.createElement("a");
    link.href = retailer.url(book);
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = retailer.name;
    links.appendChild(link);
  });

  return node;
}

function extractGoogleSale(item) {
  const saleInfo = item?.saleInfo;
  const price = saleInfo?.retailPrice || saleInfo?.listPrice;
  if (!price?.amount) return null;

  return {
    amount: price.amount,
    currency: price.currencyCode || "USD",
    country: saleInfo.country,
    kind: saleInfo.isEbook ? "eBook price" : "Public price",
    saleability: saleInfo.saleability,
  };
}

function formatSale(sale) {
  if (!sale) return "No public price";
  if (sale.currency === "USD") return moneyFormatter.format(sale.amount);
  return `${sale.amount.toFixed(2)} ${sale.currency}`;
}

async function findSaleByIsbn(book) {
  const isbns = book.isbns.slice(0, 5);
  for (const isbn of isbns) {
    const sale = await fetchGoogleSaleByIsbn(isbn);
    if (sale) return sale;
  }
  return null;
}

async function fetchGoogleSaleByIsbn(isbn) {
  if (googleSaleCache.has(isbn)) return googleSaleCache.get(isbn);

  try {
    const response = await fetch(buildGoogleBooksUrl(`isbn:${isbn}`, 5));
    if (!response.ok) throw new Error("Google Books ISBN request failed");

    const data = await response.json();
    const sale = (data.items || []).map(extractGoogleSale).find(Boolean) || null;
    googleSaleCache.set(isbn, sale);
    return sale;
  } catch (error) {
    console.warn(`Could not load price for ISBN ${isbn}`, error);
    googleSaleCache.set(isbn, null);
    return null;
  }
}

function buildGoogleBooksUrl(query, maxResults) {
  const url = new URL("https://www.googleapis.com/books/v1/volumes");
  url.searchParams.set("q", query);
  url.searchParams.set("maxResults", String(maxResults));
  url.searchParams.set("printType", "books");
  url.searchParams.set("country", "US");
  return url;
}

function createPriceLabel(title, subtitle) {
  const label = document.createElement("span");
  const titleNode = document.createElement("span");
  const subtitleNode = document.createElement("small");
  titleNode.textContent = title;
  subtitleNode.textContent = subtitle;
  label.append(titleNode, subtitleNode);
  return label;
}

function createPriceValue(value) {
  const strong = document.createElement("strong");
  strong.textContent = value;
  return strong;
}

function coverUrl(coverId) {
  if (!coverId) return fallbackCover("Book");
  return `https://covers.openlibrary.org/b/id/${coverId}-M.jpg`;
}

function fallbackCover(title) {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="188" height="284" viewBox="0 0 188 284">
      <rect width="188" height="284" fill="#e8e0d2"/>
      <rect x="20" y="28" width="148" height="228" rx="8" fill="#256c68"/>
      <text x="94" y="142" text-anchor="middle" dominant-baseline="middle" fill="#fffdf7" font-family="Arial" font-size="18" font-weight="700">${escapeSvg(title).slice(0, 24)}</text>
    </svg>
  `;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

function renderEmpty(message) {
  clearResults();
  const empty = document.createElement("div");
  empty.className = "empty-state";
  empty.textContent = message;
  results.appendChild(empty);
}

function clearResults() {
  results.replaceChildren();
}

function setStatus(message) {
  statusText.textContent = message;
}

function searchLabel(book) {
  return [book.title, book.authors[0], book.isbn].filter(Boolean).join(" ");
}

function normalizeTitle(title) {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function findLooseGoogleMatch(title, items) {
  const normalized = normalizeTitle(title);
  return items.find((item) => {
    const candidate = normalizeTitle(item.volumeInfo?.title || "");
    return candidate && (candidate.includes(normalized) || normalized.includes(candidate));
  });
}

function escapeSvg(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
