// Riff content script.
// Passive read of the profile the user is viewing on LinkedIn, Sales Navigator,
// or LinkedIn Recruiter. Each surface has a different DOM, so we route on URL
// and have surface-specific parsers with shared utilities.
//
// Triggered ONLY by an explicit RIFF_EXTRACT_PROFILE message from the popup.
// No background prefetching, no bulk traversal, no automation.

(function () {
  'use strict';

  // ---------- shared utilities ----------

  function safeText(el) {
    return el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
  }

  function findFirst(selectors, root) {
    root = root || document;
    for (const sel of selectors) {
      try {
        const el = root.querySelector(sel);
        if (el) return el;
      } catch (e) { /* bad selector, skip */ }
    }
    return null;
  }

  function findSectionByHeading(text) {
    const sections = Array.from(document.querySelectorAll('section'));
    return sections.find(s => {
      const h2 = s.querySelector('h2');
      return h2 && new RegExp(text, 'i').test(h2.textContent);
    });
  }

  function detectSurface(href) {
    href = href || window.location.href;
    if (/linkedin\.com\/sales\/lead\//.test(href)) return 'sales_navigator';
    if (/linkedin\.com\/talent\/profile\//.test(href)) return 'linkedin_recruiter';
    if (/linkedin\.com\/in\//.test(href)) return 'linkedin_profile';
    return 'unknown';
  }

  // ---------- surface 1: regular linkedin.com/in/<handle> ----------

  function parseLinkedInProfile() {
    const main = document.querySelector('main') || document.body;

    const nameEl = findFirst(
      ['h1.text-heading-xlarge', 'h1.inline.t-24', 'main h1', 'h1'],
      main
    );

    const headlineEl = findFirst(
      ['div.text-body-medium.break-words', 'div.text-body-medium'],
      main
    );

    let about = '';
    const aboutSection = findSectionByHeading('^About');
    if (aboutSection) {
      const aboutText = aboutSection.querySelector(
        'div.inline-show-more-text, .pv-shared-text-with-see-more, span[aria-hidden="true"]'
      );
      about = safeText(aboutText).slice(0, 2000);
    }

    let currentRole = '';
    let currentCompany = '';
    const expSection = findSectionByHeading('Experience');
    if (expSection) {
      const firstItem = expSection.querySelector('li');
      if (firstItem) {
        const spans = firstItem.querySelectorAll('span[aria-hidden="true"]');
        if (spans[0]) currentRole = spans[0].textContent.trim();
        if (spans[1]) currentCompany = spans[1].textContent.trim().replace(/\s+·.+$/, '');
      }
    }

    return {
      name: safeText(nameEl),
      headline: safeText(headlineEl),
      about,
      currentRole,
      currentCompany,
    };
  }

  // ---------- surface 2: Sales Navigator ----------
  //
  // Sales Navigator wraps profiles in a #profile-card-section structure. Class
  // names are aggressively randomized; we rely on data-attributes and structural
  // selectors that have stayed reasonably stable since the 2024 redesign.

  function parseSalesNavigator() {
    // Name: usually inside a data-anonymize="person-name"
    const nameEl = findFirst([
      'h1[data-anonymize="person-name"]',
      'span[data-anonymize="person-name"]',
      'header h1',
    ]);

    // Headline / current title:
    const titleEl = findFirst([
      'span[data-anonymize="title"]',
      'div[data-anonymize="headline"]',
    ]);

    // Current company:
    const companyEl = findFirst([
      'a[data-anonymize="company-name"]',
      'span[data-anonymize="company-name"]',
    ]);

    // About — Sales Nav often labels this "About" in a section header:
    let about = '';
    const aboutHeading = Array.from(document.querySelectorAll('h2, h3'))
      .find(h => /^about/i.test(h.textContent.trim()));
    if (aboutHeading) {
      // Walk to the nearest content container.
      let p = aboutHeading.parentElement;
      while (p && !p.querySelector('p, span[data-anonymize], div[data-anonymize]')) {
        p = p.parentElement;
      }
      if (p) about = safeText(p.querySelector('p, span[data-anonymize], div[data-anonymize]')).slice(0, 2000);
    }

    return {
      name: safeText(nameEl),
      headline: safeText(titleEl),
      about,
      currentRole: safeText(titleEl),
      currentCompany: safeText(companyEl),
    };
  }

  // ---------- surface 3: LinkedIn Recruiter ----------
  //
  // Recruiter has yet another DOM. The most stable elements have data-test-* attrs.

  function parseLinkedInRecruiter() {
    const nameEl = findFirst([
      'h1[data-test-id="profile-name"]',
      'h1[data-test-pinned-comment-id="profile-name"]',
      '.profile-info h1',
      'header h1',
    ]);

    const titleEl = findFirst([
      'p[data-test-id="profile-headline"]',
      '[data-test-id="profile-headline"]',
      '.profile-headline',
    ]);

    const companyEl = findFirst([
      '[data-test-id="current-company-name"]',
      '.current-company',
    ]);

    let about = '';
    const summaryEl = findFirst([
      '[data-test-id="profile-summary"]',
      '.profile-summary',
      'section.summary',
    ]);
    if (summaryEl) about = safeText(summaryEl).slice(0, 2000);

    return {
      name: safeText(nameEl),
      headline: safeText(titleEl),
      about,
      currentRole: safeText(titleEl),
      currentCompany: safeText(companyEl),
    };
  }

  // ---------- main extractor ----------

  function extractProfile() {
    const surface = detectSurface();
    let parsed;
    switch (surface) {
      case 'sales_navigator':
        parsed = parseSalesNavigator();
        break;
      case 'linkedin_recruiter':
        parsed = parseLinkedInRecruiter();
        break;
      case 'linkedin_profile':
      default:
        parsed = parseLinkedInProfile();
        break;
    }

    return {
      profileUrl: window.location.href,
      surface,
      name: parsed.name,
      headline: parsed.headline,
      about: parsed.about,
      currentRole: parsed.currentRole,
      currentCompany: parsed.currentCompany,
      capturedAt: new Date().toISOString(),
    };
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg && msg.type === 'RIFF_EXTRACT_PROFILE') {
      try {
        const profile = extractProfile();
        sendResponse({ ok: true, profile });
      } catch (e) {
        sendResponse({ ok: false, error: String((e && e.message) || e) });
      }
      return true;
    }
  });
})();
