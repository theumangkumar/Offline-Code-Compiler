/**
 * Advanced Plagiarism Detection v2.5
 * - Identifier normalization
 * - Structural similarity
 * - Line-by-line matching
 * - Heatmap data for visualization
 */

// ==================== Comment Removal ====================

function removeComments(code, language) {
    let cleaned = code;
    switch (language.toLowerCase()) {
        case 'python':
            cleaned = cleaned.replace(/#.*$/gm, '');
            cleaned = cleaned.replace(/'''[\s\S]*?'''/g, '');
            cleaned = cleaned.replace(/"""[\s\S]*?"""/g, '');
            break;
        case 'c':
        case 'c++':
        case 'cpp':
        case 'java':
            cleaned = cleaned.replace(/\/\/.*$/gm, '');
            cleaned = cleaned.replace(/\/\*[\s\S]*?\*\//g, '');
            break;
    }
    return cleaned;
}

// ==================== Identifier Normalization ====================

function normalizeIdentifiers(code, language) {
    // Remove string literals first (replace with placeholder)
    let normalized = code.replace(/"([^"\\]|\\.)*"/g, '"STR"');
    normalized = normalized.replace(/'([^'\\]|\\.)*'/g, "'STR'");

    // Keywords that should NOT be normalized
    const keywords = {
        'c': ['auto', 'break', 'case', 'char', 'const', 'continue', 'default', 'do', 'double', 'else', 'enum', 'extern', 'float', 'for', 'goto', 'if', 'int', 'long', 'register', 'return', 'short', 'signed', 'sizeof', 'static', 'struct', 'switch', 'typedef', 'union', 'unsigned', 'void', 'volatile', 'while', 'printf', 'scanf', 'main', 'include', 'define', 'stdio', 'stdlib', 'string', 'NULL'],
        'cpp': ['auto', 'break', 'case', 'char', 'class', 'const', 'continue', 'default', 'delete', 'do', 'double', 'else', 'enum', 'extern', 'float', 'for', 'friend', 'goto', 'if', 'inline', 'int', 'long', 'namespace', 'new', 'operator', 'private', 'protected', 'public', 'register', 'return', 'short', 'signed', 'sizeof', 'static', 'struct', 'switch', 'template', 'this', 'throw', 'try', 'typedef', 'union', 'unsigned', 'using', 'virtual', 'void', 'volatile', 'while', 'cout', 'cin', 'endl', 'include', 'iostream', 'vector', 'string', 'map', 'set', 'main', 'std', 'printf', 'scanf', 'NULL', 'nullptr'],
        'java': ['abstract', 'assert', 'boolean', 'break', 'byte', 'case', 'catch', 'char', 'class', 'const', 'continue', 'default', 'do', 'double', 'else', 'enum', 'extends', 'final', 'finally', 'float', 'for', 'goto', 'if', 'implements', 'import', 'instanceof', 'int', 'interface', 'long', 'native', 'new', 'package', 'private', 'protected', 'public', 'return', 'short', 'static', 'strictfp', 'super', 'switch', 'synchronized', 'this', 'throw', 'throws', 'transient', 'try', 'void', 'volatile', 'while', 'System', 'out', 'println', 'print', 'Scanner', 'String', 'Integer', 'main', 'args', 'nextInt', 'nextLine', 'Math'],
        'python': ['False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try', 'while', 'with', 'yield', 'print', 'input', 'int', 'str', 'float', 'len', 'range', 'list', 'dict', 'set', 'tuple', 'map', 'filter', 'sorted', 'enumerate', 'zip', 'open', 'self', '__init__', '__main__', '__name__']
    };

    const lang = language.toLowerCase().replace('c++', 'cpp');
    const kw = keywords[lang] || keywords['c'];
    const kwSet = new Set(kw);

    // Replace identifiers with generic tokens
    let varCounter = 0;
    let funcCounter = 0;
    const varMap = {};

    normalized = normalized.replace(/\b([a-zA-Z_][a-zA-Z0-9_]*)\b/g, (match) => {
        if (kwSet.has(match)) return match;
        if (/^\d/.test(match)) return match;

        if (!varMap[match]) {
            // Heuristic: function names often followed by (
            varCounter++;
            varMap[match] = `V${varCounter}`;
        }
        return varMap[match];
    });

    return normalized;
}

// ==================== Tokenization ====================

function tokenize(code) {
    const cleaned = code.replace(/\s+/g, ' ').trim();
    const tokens = cleaned.match(/[a-zA-Z_]\w*|[0-9]+|\S/g) || [];
    return tokens;
}

// ==================== Structural Tokens ====================

function getStructuralTokens(code, language) {
    // Extract only structural elements: keywords, operators, control flow
    const cleaned = removeComments(code, language);
    const normalized = normalizeIdentifiers(cleaned, language);
    const tokens = tokenize(normalized);
    return tokens;
}

// ==================== Similarity Algorithms ====================

function jaccardSimilarity(tokens1, tokens2) {
    const set1 = new Set(tokens1);
    const set2 = new Set(tokens2);
    const intersection = new Set([...set1].filter(x => set2.has(x)));
    const union = new Set([...set1, ...set2]);
    if (union.size === 0) return 0;
    return intersection.size / union.size;
}

function nGramSimilarity(tokens1, tokens2, n = 3) {
    function getNGrams(tokens, n) {
        const ngrams = new Set();
        for (let i = 0; i <= tokens.length - n; i++) {
            ngrams.add(tokens.slice(i, i + n).join(' '));
        }
        return ngrams;
    }
    const ngrams1 = getNGrams(tokens1, n);
    const ngrams2 = getNGrams(tokens2, n);
    const intersection = new Set([...ngrams1].filter(x => ngrams2.has(x)));
    const union = new Set([...ngrams1, ...ngrams2]);
    if (union.size === 0) return 0;
    return intersection.size / union.size;
}

// ==================== Line-by-Line Matching ====================

function getMatchingLines(code1, code2, language) {
    const lines1 = removeComments(code1, language).split('\n').map(l => l.trim()).filter(l => l.length > 0);
    const lines2 = removeComments(code2, language).split('\n').map(l => l.trim()).filter(l => l.length > 0);

    const matches = [];
    const normalized1 = lines1.map(l => normalizeIdentifiers(l, language).replace(/\s+/g, ''));
    const normalized2 = lines2.map(l => normalizeIdentifiers(l, language).replace(/\s+/g, ''));

    for (let i = 0; i < normalized1.length; i++) {
        if (normalized1[i].length < 3) continue; // Skip trivial lines
        for (let j = 0; j < normalized2.length; j++) {
            if (normalized1[i] === normalized2[j]) {
                matches.push({
                    line1: i + 1,
                    line2: j + 1,
                    content1: lines1[i],
                    content2: lines2[j]
                });
                break;
            }
        }
    }

    return matches;
}

// ==================== Main Comparison ====================

function compareCodes(code1, code2, language) {
    const clean1 = removeComments(code1, language);
    const clean2 = removeComments(code2, language);

    // Standard token comparison
    const tokens1 = tokenize(clean1);
    const tokens2 = tokenize(clean2);
    const jaccard = jaccardSimilarity(tokens1, tokens2);
    const ngram = nGramSimilarity(tokens1, tokens2, 3);

    // Structural comparison (with normalized identifiers)
    const struct1 = getStructuralTokens(code1, language);
    const struct2 = getStructuralTokens(code2, language);
    const structSim = nGramSimilarity(struct1, struct2, 4);

    // Weighted average
    const rawSimilarity = (jaccard * 0.2 + ngram * 0.4 + structSim * 0.4) * 100;
    const similarity = Math.round(rawSimilarity * 100) / 100;

    // Line matching
    const matchingLines = getMatchingLines(code1, code2, language);

    return {
        similarity,
        normalizedSimilarity: Math.round(structSim * 10000) / 100,
        matchingLines,
        matchingLineCount: matchingLines.length
    };
}

function runPlagiarismCheck(submissions, threshold = 60) {
    const results = [];

    for (let i = 0; i < submissions.length; i++) {
        for (let j = i + 1; j < submissions.length; j++) {
            const s1 = submissions[i];
            const s2 = submissions[j];

            if (s1.question_id !== s2.question_id) continue;

            const comparison = compareCodes(s1.code, s2.code, s1.language);

            results.push({
                roll_number_1: s1.roll_number,
                roll_number_2: s2.roll_number,
                question_id: s1.question_id,
                similarity_score: comparison.similarity,
                normalized_similarity: comparison.normalizedSimilarity,
                code_1: s1.code,
                code_2: s2.code,
                matching_lines: JSON.stringify(comparison.matchingLines),
                flagged: comparison.similarity >= threshold ? 1 : 0
            });
        }
    }

    return results;
}

module.exports = { compareCodes, runPlagiarismCheck, normalizeIdentifiers, getMatchingLines };
