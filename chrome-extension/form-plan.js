// Pure matching runs in the extension panel. The page reader only sees the
// selected writes, and unselected answers never leave the extension.
(() => {
  const { key, words, restricted } = globalThis.YDYForms;
  const months = "january february march april may june july august september october november december".split(" ");

  function dateParts(raw) {
    const s = key(raw).replace(/\./g, "");
    let match = s.match(/^((?:19|20)\d\d)(?:[-/](\d{1,2})(?:[-/](\d{1,2}))?)?$/);
    if (!match) {
      const local = s.match(/^([a-z]+|\d{1,2})[ /-]((?:19|20)\d\d)$/);
      if (!local) return {};
      const month = /^\d/.test(local[1]) ? local[1] : months.findIndex(m =>
        [m, m.slice(0, 3), m === "september" ? "sept" : ""].includes(local[1])) + 1;
      match = [s, local[2], month];
    }
    const [, year, month, day] = match;
    const result = { year };
    if (Number(month) >= 1 && Number(month) <= 12) {
      result.month = String(month).padStart(2, "0");
      if (Number(day) >= 1 && Number(day) <= 31) result.day = day.padStart(2, "0");
    }
    return result;
  }

  function range(str) {
    const span = key(str).match(/^(.+?)\s*(?:[–—]|\s+-\s+|\bto\b|-(?=(?:19|20)\d{2}$|present$|current$))\s*(.+)$/i);
    if (!span) return { start: {}, end: {} };
    const start = dateParts(span[1]), end = dateParts(span[2]);
    const current = /^(present|current|now|today|ongoing)$/i.test(span[2]);
    return { start, end, current: current ? true : end.year ? false : undefined };
  }

  function dateValue(field, date, hints) {
    const { year, month, day } = date;
    if (!year) return;
    if (field.dateUnit === "year") return year;
    if (field.dateUnit === "month") return month && String(Number(month));
    if (field.kind === "date") return day && [year, month, day].join("-");
    if (field.kind === "month") return month && year + "-" + month;
    if (/\b(year|yyyy)\b/.test(hints) && !/\bmonth\b/.test(hints)) return year;
    if (/\b(month|mm)\b/.test(hints) && !/\byear\b/.test(hints)) {
      if (!month) return;
      if (field.choices.length) {
        const name = months[Number(month) - 1];
        return field.choices.find(value => [name, name.slice(0, 3), month, String(Number(month))].includes(key(value)));
      }
      return field.kind === "number" ? String(Number(month)) : month;
    }
    if (field.placeholder?.toLowerCase() === "yyyy-mm") return month && year + "-" + month;
    if (field.placeholder?.toLowerCase() === "mm/dd/yyyy") return day && [month, day, year].join("/");
    return month && month + "/" + year;
  }

  function rowKey(field) {
    const hints = words(field.label + " " + field.hints + " " + field.placeholder);
    if (field.group === "links") return "url";
    if (field.group === "education") {
      if (/\bfirst year attended\b/.test(hints)) return "";
      if (/\blast year attended\b/.test(hints)) return "graduation";
      if (/^(?:year|graduation year|year completed|year of graduation|year graduated|to(?: \(actual or expected\))?)$/.test(words(field.label))) return "graduation";
      if (/\bdegree\b/.test(hints)) return "degree";
      if (/\b(school|university|institution|college)\b/.test(hints)) return "school";
      if (/\b(graduation|last year|end date|year graduated|year received|year completed|year of completion|to year|end year)\b/.test(hints)) return "graduation";
      return "";
    }
    if (/\b(currently work|current job|current role|present employer|i still work|currently employed)\b/.test(hints) && field.kind === "checkbox") return "current";
    if (/\b(start|from|begin)\b/.test(hints)) return "start";
    if (/\b(end|to|until)\b/.test(hints)) return "end";
    if (/^(role|job role)$/.test(words(field.label)) || /\b(job title|position title|role title|title|position)\b/.test(hints)) return "role";
    if (/\b(location|job location|place)\b/.test(hints)) return "location";
    if (/\b(description|responsibilities|achievements|duties|job summary|accomplishments)\b/.test(hints)) return "bullets";
    if (/\b(company|employer|organization)\b/.test(hints)) return "company";
    return "";
  }

  // A populated identity is a constraint, never just a vote. Only a unique,
  // unclaimed record satisfying every such constraint may supply other values.
  function reconcile(fields, group, records) {
    const groups = new Map();
    const section = fields.filter(f => f.group === group);
    for (const field of section) {
      if (field.kind === "add") continue;
      const id = field.row || "1";
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(field);
    }
    const map = new Map(), blank = [], matches = new Map();
    const populated = f => typeof f.current === "boolean" ? f.current : !!key(f.current);
    let conflict = false;
    for (const row of groups.values()) {
      const primary = row.map(rowKey).filter(name => ["company", "role", "school", "degree", "url"].includes(name));
      if (primary.length !== new Set(primary).size) {
        conflict = true;
        continue;
      }
      const filled = row.filter(populated);
      if (!filled.length) {
        blank.push(row);
        continue;
      }
      const identity = filled.filter(f => rowKey(f) && rowKey(f) !== "bullets");
      const possible = identity.length ? records.filter(record => identity.every(field => {
        const expected = rowValue(field, record);
        if (expected == null || expected === "") return false;
        if (typeof expected === "boolean") return field.current === expected;
        if (matchesValue(field, expected)) return true;
        if (!["start", "end"].includes(rowKey(field))) return false;
        const a = dateParts(expected), b = dateParts(field.current);
        return !!a.year && a.year === b.year && a.month === b.month && a.day === b.day;
      })) : [];
      if (possible.length !== 1) conflict = true;
      for (const record of possible) {
        if (matches.has(record) || possible.length !== 1) {
          matches.set(record, null);
          conflict = true;
        } else matches.set(record, row);
      }
    }
    for (const [record, row] of matches) if (row) for (const field of row) map.set(field, record);
    const unclaimed = records.filter(record => !matches.has(record));
    // Reserve existing records before assigning genuinely empty new rows in
    // resume order. An unresolved parsed row might already contain one of them.
    if (!conflict) for (const row of blank) {
      const record = unclaimed.shift();
      if (record) for (const field of row) map.set(field, record);
    }
    return { map, missing: !section.length || conflict ? 0 : unclaimed.length, conflict };
  }

  function matchesValue(field, expected) {
    return key(expected) === key(field.current) ||
      (field.dateUnit === "month" && /^\d\d$/.test(field.current) && String(Number(field.current)) === expected);
  }

  function rowValue(field, source) {
    const name = rowKey(field);
    if (!source || !name) return;
    if (name === "bullets") return source.bullets?.map(line => "• " + line).join("\n");
    const hints = words([field.label, field.hints, field.placeholder].join(" "));
    if (name === "graduation") {
      const year = dateParts(source.year);
      return /\b(month|mm)\b/.test(hints) ? dateValue(field, year, hints) : year.year;
    }
    if (["current", "start", "end"].includes(name)) {
      const dates = range(source.dates);
      return name === "current" ? dates.current : dateValue(field, dates[name], hints);
    }
    return source[name];
  }

  const aliases = {
    fullName: /^(?:your |legal )?(?:full name|name|first and last name|full legal name)$/,
    firstName: /^(?:legal |your )?(?:first name|given name|given name \(western script\))$/,
    lastName: /^(?:legal |your )?(?:last name|family name|surname|family name \(western script\))$/,
    preferredFirstName: /^(?:your )?preferred (?:first|given) name$/,
    preferredLastName: /^(?:your )?preferred (?:last|family) name$/,
    city: /^(?:(?:your |current |home )?city|city of residence|what city do you (?:currently )?live in\??)$/,
    state: /^(?:(?:your |current |home )?state(?: or province)?|state of residence|which state or province do you (?:currently )?live in\??)$/,
    country: /^(?:(?:your |current |home )?country(?: of residence)?|what is your current country of residence\??|please select the country where you currently reside)$/,
    postalCode: /^(?:(?:your |current |home )?(?:zip|postal)(?: code)?|what is the zip code of your primary residence\??)$/,
    email: /^(?:your |personal |primary |contact )?(?:email|e mail)(?: address)?$/,
    phone: /^(?:your |primary |mobile |cell |contact )?(?:phone|telephone|mobile|cell)(?: number)?$/,
    location: /^(?:(?:your |current |home )?location(?: \(city\))?|(?:pls|please) share your current location\s*\??)$/,
    linkedin: /^linked ?in(?: profile)?(?: url| link)?$/,
    github: /^git ?hub(?: profile)?(?: url| link)?$/,
    website: /^(?:personal |portfolio )?(?:website|web site|portfolio|homepage)(?: url| link)?$/,
    currentCompany: /^(?:(?:current|most recent) (?:company|employer)(?: name)?|company name|who is your current or previous employer\??|please provide the name of your current \(or most recent\) company)$/,
    currentRole: /^(?:(?:current|most recent) (?:job title|position|role|title)|what is your current or previous job title\??)$/,
    summary: /^(?:(?:professional|personal|resume) )?summary$/,
    coreCompetencies: /^(?:skills|key skills|core competencies|list your skills|skills and competencies)$/,
  };

  const usCountry = value => /^(?:u\.?s\.?(?:a\.?)?|united states(?: of america)?)$/i.test(key(value));

  // A board may label the same country "US" or put "(US)" before a
  // state. Only resolve a single, exact equivalent from the visible list.
  function addressChoice(field, property, packet, value) {
    if (!value || !usCountry(packet.country) || !["select", "combo"].includes(field.kind)) return value;
    const candidates = field.choices.filter(option => property === "country"
      ? usCountry(option)
      : key(option).replace(/^\(us\) /, "") === key(value));
    return candidates.length === 1 ? candidates[0] : undefined;
  }

  function personal(field, packet) {
    const label = words(field.label).replace(/ \((?:required|optional)\)$/, "");
    if (field.kind === "file") {
      const resume = /^(?:(?:attach|upload)(?: your| a)? )?(?:resume|résumé|cv|resume cv|cv resume|curriculum vitae)(?: file)?$/i.test(label);
      const file = packet.resumeFile;
      const allowed = field.accept.toLowerCase().split(",").map(s => s.trim());
      if (resume && file && (!field.accept || allowed.some(a => a === "*/*" || a === file.mime || (a.startsWith(".") && file.name.toLowerCase().endsWith(a))))) return { file, value: file.name };
      return {};
    }
    if (field.kind === "checkbox") return {};
    if (restricted(field.label) || restricted(field.hints)) return {};
    if (/^(?:city and state|city, state|what is your current place of residence \(city and state\)\??|in which city and state do you currently reside in\??)$/.test(label) ||
        (/^if located in the us, in what city and state do you reside\??$/.test(label) && usCountry(packet.country))) {
      return { value: packet.city && packet.state && packet.city + ", " + packet.state };
    }
    const usState = /^what u ?s state do you currently reside in\??$/.test(label);
    const property = usState && usCountry(packet.country) ? "state" :
      Object.keys(aliases).find(name => aliases[name].test(label));
    if (property) {
      let value = packet[property];
      if (["country", "state"].includes(property)) value = addressChoice(field, property, packet, value);
      if (property === "coreCompetencies") {
        value = field.kind === "combo" ? field.choices.find(choice => value.some(v => key(v) === key(choice))) : value.join(", ");
      }
      if (["currentCompany", "currentRole"].includes(property) && !value) {
        const current = packet.experience.filter(job => range(job.dates).current);
        if (current.length === 1) value = property === "currentCompany" ? current[0].company : current[0].role;
      }
      return { value };
    }
    const matches = [...packet.savedAnswers, ...(packet.formAnswers || [])].filter(a => key(a.question) === key(field.label));
    const answer = matches[0];
    if (matches.some(a => key(a.answer) !== key(answer.answer))) return {};
    if (answer?.source === "resume" && !["radio", "combo", "select", "text"].includes(field.kind)) return {};
    const canSave = !answer && ["text", "textarea", "number", "select", "radio", "combo"].includes(field.kind) &&
      YDYForms.workQuestion(field.label) && !restricted(field.label) && field.label.length <= 300 && /[a-z]{3,}/i.test(field.label);
    return { value: answer?.answer, canSave, saved: answer?.source === "user", evidence: answer?.evidence };
  }

  function plan(view, packet, board) {
    const proposed = [], manual = [], add = [], unchanged = [];
    const groups = {
      experience: packet.experience,
      education: packet.education,
      links: [...new Set([packet.linkedin, packet.github, packet.website].filter(Boolean))].map(url => ({ url })),
    };
    const rows = {};
    for (const [group, records] of Object.entries(groups)) {
      const result = reconcile(view.fields, group, records);
      rows[group] = result.map;
      const noun = { experience: "job", education: "school", links: "website" }[group];
      if (result.conflict) manual.push({ label: "Match the existing " + noun + " rows to your resume before adding any more." });
      if (!result.missing || board !== "Workday") continue;
      const buttons = view.fields.filter(f => f.kind === "add" && f.group === group);
      const button = buttons.length === 1 && buttons[0];
      if (button) add.push({ index: button.index, label: "Add one " + noun + " row", missing: result.missing });
      else if (view.step === "My Experience") manual.push({ label: "Add " + result.missing + " more " + noun + (result.missing === 1 ? " row" : " rows") + " and preview again." });
    }

    const attachments = view.fields.filter(f => f.kind === "file" && !f.letter && personal(f, packet).file);
    const asked = new Set();
    // A form can use zero-based array keys or nonconsecutive row IDs.
    // Number rows as they appear to the applicant, keeping raw IDs for matching.
    const displayRows = new Map();
    function rowNumber(field) {
      if (!displayRows.has(field.group)) displayRows.set(field.group, new Map());
      const numbers = displayRows.get(field.group);
      if (!numbers.has(field.row)) numbers.set(field.row, numbers.size + 1);
      return numbers.get(field.row);
    }
    const addManual = (field, label, reason, canSave) => {
      if (asked.has(label)) return;
      asked.add(label);
      manual.push({ label, reason, required: field.required, question: canSave ? field.label : undefined });
    };
    // Split Workday dates display the month first but validate it against
    // the year. Only pair controls in the same role and date direction.
    const years = new Map();
    const dateKey = field => [field.row, rowKey(field)].join("/");
    for (const field of view.fields) {
      if (field.dateUnit !== "year") continue;
      const id = dateKey(field);
      years.set(id, years.has(id) ? null : field);
    }
    for (const field of view.fields) {
      if (field.kind === "add") continue;
      if (field.letter) {
        const { mixed, note, status } = field.letter;
        const document = mixed ? "Résumé or cover letter" : note ? "Cover note" : "Cover letter";
        const file = field.kind === "file";
        manual.push({
          label: [document, file ? "File upload" : "Text", mixed ? "Check instructions" : status].join(" · "),
          reason: mixed ? "Check which document belongs here and handle it on the site." :
            field.current ? "Check the existing entry on the site." :
            file ? "Attach the letter yourself if needed." : "Paste your own text on the site if needed.",
        });
        continue;
      }
      const record = rows[field.group]?.get(field);
      const prefix = field.group ? ({ experience: "Job", education: "School", links: "Link" }[field.group] + " " + rowNumber(field) + " · ") : "";
      const part = field.group === "experience" && rowKey(field);
      const direction = /^(month|year|mm|yyyy)$/i.test(key(field.label))
        ? part === "start" ? "From · " : part === "end" ? "To · " : "" : "";
      const label = prefix + direction + field.label;
      const data = field.group ? { value: rowValue(field, record) } : personal(field, packet);
      let { value, file, canSave, saved } = data;
      let choice, original, requiresYear;
      if (record && part === "end" && range(record.dates).current && !field.current) continue;
      if (value === undefined || value === "" || value === null || (field.kind === "file" && (!file || field.current || attachments.length !== 1))) {
        addManual(field, label, field.kind === "file" ? "Check the attachment yourself." : "Your answer needed.", canSave);
        continue;
      }
      if (field.kind === "radio") {
        const candidates = view.fields.filter(f => f.kind === "radio" && key(f.label) === key(field.label) && key(f.option) === key(value));
        if (candidates.length !== 1) addManual(field, label, "Choose the matching option.");
        if (candidates[0] !== field || candidates.length !== 1) continue;
        value = true;
      }
      if (["select", "combo"].includes(field.kind)) {
        const matches = field.choices.flatMap((option, i) => key(option) === key(value) ? [i] : []);
        if (matches.length !== 1) {
          addManual(field, label, field.kind === "combo" ? "Open the choices and preview again, or choose manually." : "Choose the matching option.");
          continue;
        }
        choice = matches[0];
        value = field.choices[choice];
      }
      if (field.dateUnit === "month") {
        const year = years.get(dateKey(field));
        if (!year || !["start", "end"].includes(part) || !rowValue(year, record)) {
          addManual(field, label, "Check the year and month on the application.");
          continue;
        }
        if (!year.current) requiresYear = year.index;
      }
      if (board === "Workday" && part === "bullets" && typeof value === "string") {
        const adjusted = value.replace(/(^|\s)"([^"\n]+)"(?=$|[\s,.!?;:])/g, "$1“$2”");
        // Dropping punctuation can change a metric, a path or a code sample.
        if (/[<>{}[\]"\\]/.test(adjusted)) {
          addManual(field, label, "Workday may reject this punctuation. Enter the description yourself and preserve the meaning.");
          continue;
        }
        if (adjusted !== value) {
          original = value;
          value = adjusted;
        }
      }
      if (field.current === value || (field.dateUnit === "month" && matchesValue(field, value))) {
        unchanged.push(label);
        continue;
      }
      if ((typeof value === "string" && ((field.maxLength >= 0 && value.length > field.maxLength) ||
          (field.kind !== "textarea" && /[\n\r]/.test(value)) || (field.kind === "number" && !/^-?\d+(?:\.\d+)?$/.test(value)))) ||
          (field.kind === "checkbox" && typeof value !== "boolean")) {
        addManual(field, label, "Check the requested format.");
        continue;
      }
      proposed.push({
        index: field.index, label, value, choice, file, saved, original, requiresYear, evidence: data.evidence,
        display: field.kind === "radio" ? field.option : typeof value === "boolean" ? value ? "Checked" : "Unchecked" : value,
        previous: field.kind === "radio" ? field.selected : typeof field.current === "boolean" ? field.current ? "Checked" : "" : field.current,
      });
    }
    // Keep preview and write order identical even when the page puts a
    // month before its year. Never supply an unselected year implicitly.
    const ordered = new Set();
    const byIndex = new Map(proposed.map(item => [item.index, item]));
    // Workday removes the end date immediately when "currently work here"
    // is checked. Finish the other fields before that row changes shape.
    const closesRow = item => {
      const field = view.fields[item.index];
      return board === "Workday" && field?.group === "experience" && rowKey(field) === "current";
    };
    for (const item of proposed.sort((a, b) => Number(closesRow(a)) - Number(closesRow(b)))) {
      if (item.requiresYear !== undefined) {
        const year = byIndex.get(item.requiresYear);
        if (!year) {
          addManual(view.fields[item.index], item.label, "Enter the year and month yourself.");
          continue;
        }
        ordered.add(year);
      }
      ordered.add(item);
    }
    return { proposed: [...ordered], add, manual, unchanged };
  }
  globalThis.YDYPlan = plan;
})();
