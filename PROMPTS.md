# Prompts used

Bizly was built with AI coding assistants. Below is what we asked them, in order, grouped by topic. These are summaries of our requests, not the messages word for word.

- **B2B, B2C, joining the apps, presentation:** Claude Code, in VS Code.
- **My business (finance):** built by a colleague with Lovable, then joined into Bizly.

The prompts the app itself sends to Gemini are listed at the end.

---

## Part 1: B2B, B2C and the joined app

### 1. The basic idea
- Start from an older scraper of mine and turn it into a personalised agent for companies that want new clients.
- A clean, intuitive interface anyone can use: the user gives the field the companies work in and the place, and the program finds them. Suggest other options that make searching easier.
- The interface must not look AI-generated. It runs on localhost, in the browser.

### 2. Direction: partners, not websites
- No focus on (WordPress) websites any more. Imagine a software company selling the tool to a business that wants new partners in a field (construction, logistics, factories) in Romania or abroad, without browsing the internet for days.
- Kinds of companies to choose from, plus a search bar for anything specific ("only manicure salons"), filtered by region.
- Counties that can be clicked on the map, in every country, or at least in Romania's neighbours.
- It is a university project, not a product for sale.

### 3. Planning the AI part
- How could AI be used in the platform? The sales analysis comes next, possibly done by a colleague; in the end everything must be one application. Discuss and plan before building.
- Little time (the presentation is the next day) and a free API only.
- Do the clients' own data need to be used to train the AI? Generate test data for an imaginary company.

### 4. Login and database
- A login page with username and password: bold and good-looking, not too AI-looking, keeping the colours.
- Save users in the SQL Server database we created in SSMS, together with what each one does in the app (searches, companies viewed), so several users can work at the same time and each sees only their own.
- Should the app data go into a NoSQL store such as Firestore instead? Explain in Romanian how saving it as JSON in SQL Server works.
- Build the database after the sheets and formats of the demo Excel file, because the colleague builds the finance part on that format. Explain it briefly in Romanian.

### 5. B2C
- What does B2C mean, and how could it work in this app?
- What exactly does the AI do here? Explain it simply, then in Romanian for the team.
- How do we know how old the customers are and whether they need the product? From Eurostat?
- Choose B2B or B2C at login and go straight to that page.
- Gemini should also give marketing advice: analyse the product and give tips that help sell it.

### 6. Phones and sharing
- Optimise the web app for phones, the login page too: a button that shows only the map to pick the place, and one to go back and start the search.
- How can colleagues try the app for free, with their own accounts, without hosting it?

### 7. Joining the colleague's app
- Join the colleague's app (built with Lovable) with ours and with the database, so everything is one application.
- Two versions: an empty one we can give to any client and personalise, and one that builds the figures from the database.
- It must look good on phones. Add the Bizly logo.
- Keep our interface and make the colleague's part look the same.
- A master prompt for the chatbot with very strict guardrails, protecting against prompt injection and similar attacks.
- A demo video that walks through the whole app.

### 8. Presentation
- A 14-slide deck with pictures and a Word file with the text to read out while it is shown.
- It looked AI-made: make it bold and beautiful, with nice animations, without looking AI-generated.
- Move the phones up on the phone slide so their bottom bar shows; remove the "live demo" line from the last slide.
- Fill in the official hackathon template as a new file, keeping the old deck.

### 9. Repository
- Put the code on GitHub and the link into the deck.
- Check that the code has no AI-sounding comments (useful comments stay).
- All descriptions in English, with screenshots of the app in the README.
- Rename the start scripts to `start.bat` and `start_empty.bat`.

---

## Part 2: My business (the colleague's part)

### 1. The basic idea
- An accounting tool for solopreneurs, entrepreneurs and small businesses, made for a hackathon.
- Starting material: two screenshots for the style of the interface (yellow, search and map), three pages of an AI chat describing the features, and an Excel file with test data showing the format.
- This part is the financial analysis with AI. The colleague does lead generation by scraping, so the two must be easy to join later (modularity).
- It must run on localhost without complicated setup, a database or outside dependencies.
- The AI's API key is entered in the interface, in an admin area.
- First ask a few questions, so we are on the same page.

### 2. Security
- Is there a protocol for anonymising data sent to an AI hosted by others? Two measures were chosen: the AI gets only totals, not transactions, and names and tax IDs are replaced by codes.

### 3. Product direction
- Very simple, understandable for anyone, for example a 50-year-old woman who knows nothing about accounting.
- Thought of as a product to sell, not a page for uploading files.
- Easy for a business owner to use on a phone. A chatbot that sees all the company's data and explains it in plain words; search the internet and make proposals before choosing.

### 4. UX and structure
- The first UX was not good enough: explore alternatives.
- The chat should be one section, not the whole app. Look at Meta's design principles and keep Numbers, Reports and Details in mind.
- Leave room for a big feature that comes later, maybe in a drop-down menu.
- Bring the five-tab interface into the app without forgetting lead generation. Keep the yellow.

### 5. Errors
- A loading error on the `/setari` page that left the screen white.
- The chatbot did not answer, or answered with an error.
- A screenshot of Gemini's quota-exceeded error.

### 6. Marketing
- A short report on all the features of the app, including lead generation for B2B and B2C.

### 7. Look of the app
- The app "looked vibecoded": it should look like a real tool, not AI slop.
- The icons in Reports looked like AI slop. The chatbot should be recognisable at once, by the industry standard.
- Gradients, to make it more intuitive.

### 8. Last change
- The main page should be an airy Home with only the information needed, and the assistant in a floating circle at the bottom right.

---

## Prompts inside the app

What Bizly itself sends to Gemini:

| Where | What it is for |
|---|---|
| [raza/prompts/chatbot.md](raza/prompts/chatbot.md) | the master prompt of the assistant in My business |
| [raza/prompts/report.en.md](raza/prompts/report.en.md), [report.ro.md](raza/prompts/report.ro.md) | the written report on the business figures |
| [raza/avatar.py](raza/avatar.py) (`PROMPT`) | B2C: describing the three ideal customers |
| [raza/advice.py](raza/advice.py) (`PROMPT`) | B2C: marketing advice |

How the assistant is protected around its prompt: [CHATBOT.md](CHATBOT.md).
