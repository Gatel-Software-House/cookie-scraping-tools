# Compatibility Report

## Browser Support

### Tested Browsers

| Browser | Version | Status | Notes |
|---------|---------|--------|-------|
| Google Chrome | 120+ | ✅ Supported | Primary target |
| Microsoft Edge | 120+ | ✅ Supported | Chromium-based |

### Untested Browsers

| Browser | Expected Support | Notes |
|---------|------------------|-------|
| Brave | Likely works | Chromium-based, but may have additional privacy restrictions |
| Opera | Likely works | Chromium-based |
| Vivaldi | Likely works | Chromium-based |

## API Requirements

### Minimum Browser Version

Based on Chrome Extensions API documentation:

- **Manifest V3**: Chrome 88+
- **chrome.cookies API**: Chrome 88+
- **Partitioned Cookies (CHIPS)**: Chrome 114+ (optional feature)
- **Cookie `partitionKey` in getAll**: Chrome 119+

**Recommended minimum**: Chrome/Edge 120+

### Required Permissions

- `cookies` - Core permission untuk read/write cookies
- `activeTab` - Untuk membaca URL tab aktif (optional host permissions mode)

### Optional Host Permissions

- `*://*/*` - Declared as optional, requested on-demand per domain

## Feature Support Matrix

| Feature | Chrome 120+ | Edge 120+ | Notes |
|---------|-------------|-----------|-------|
| Basic cookie read/write | ✅ | ✅ | Core functionality |
| HttpOnly cookies | ✅ | ✅ | Via chrome.cookies API |
| Secure flag | ✅ | ✅ | |
| SameSite attribute | ✅ | ✅ | |
| Session vs Persistent | ✅ | ✅ | |
| Cookie prefixes (__Secure-, __Host-) | ✅ | ✅ | |
| Partitioned cookies (CHIPS) | ✅ | ✅ | Chrome 114+, may fail gracefully on older |
| Multiple cookie stores | ✅ | ✅ | Regular + Incognito |
| Host-only vs Domain cookies | ✅ | ✅ | |

## Known Limitations

### Browser Limitations

1. **Protocol restrictions**: 
   - ❌ `chrome://`, `edge://`, `file://`, `about:` - Cannot access internal pages
   - ✅ `http://`, `https://` - Fully supported

2. **Cookie attributes**:
   - Browser may clamp `expirationDate` to maximum allowed value
   - Some combinations may be rejected (e.g., SameSite=None without Secure)
   - Cookie prefix rules are enforced (`__Secure-` requires Secure, `__Host-` requires Secure + path=/ + host-only)

3. **Store ID portability**:
   - `storeId` is profile-specific and not portable
   - Must map source store to available target store during import

4. **Incognito mode**:
   - Extension must be explicitly enabled in incognito mode by user
   - Incognito cookies are in separate store (typically storeId "1")

### Extension Limitations

1. **No rollback guarantee**:
   - chrome.cookies API has no transaction support
   - Partial imports cannot be automatically rolled back
   - Best-effort snapshot-and-restore only

2. **No access to other browser state**:
   - Only cookies are exported/imported
   - localStorage, sessionStorage, IndexedDB, cache, passwords not included

3. **Session portability**:
   - Successfully imported cookies don't guarantee working login session
   - Many sites bind sessions to IP, device fingerprint, or other factors
   - Server may have revoked the session

4. **File size limits**:
   - MVP enforces 10 MB max file size, 10,000 max records
   - Large cookie sets may need to be split

## API Behavior Notes

### chrome.cookies.getAll

- Default behavior may not include partitioned cookies
- Must explicitly request with `partitionKey: {}` to get all partitions
- Filter semantics:
  - `url` param: cookies that would be sent with request to that URL
  - `domain` param: cookies with that exact domain (use "example.com", not ".example.com")

### chrome.cookies.set

- Returns `null` if cookie is rejected by browser
- Does not accept `hostOnly` or `session` as input fields (those are derived)
- For host-only cookies: omit `domain` field
- For domain cookies: include `domain` field (with or without leading dot)
- Browser enforces same-origin policy and cookie acceptance rules

### chrome.cookies.remove

- URL-based: may be ambiguous when multiple cookies exist at different paths
- Returns details of removed cookie or `null` if not found

## Testing Status

### Unit Tests

- ✅ Schema validation
- ✅ Domain scope logic
- ✅ Cookie identity & deduplication
- ✅ Validation rules (prefixes, SameSite, expiry)
- ✅ Redaction utilities

### Integration Tests

- ⚠️ Pending - Requires browser environment
- Should test: set/getAll/remove, permissions, conflict detection

### E2E Tests

- ⚠️ Pending - Requires Playwright setup with extension loading
- Should test: full export/import round-trip, UI flows

## Version History

### v1.0.0 (Current)

- Initial release
- Support for MV3, cookies API, basic export/import
- Schema version 1

## Future Compatibility Considerations

### Potential Breaking Changes

1. **Schema version increment**: If cookie format or metadata changes
2. **API deprecation**: If Chrome deprecates or changes cookies API
3. **Permission model changes**: If MV3 permission requirements change

### Planned Improvements

- Support for additional schema versions (backward compatibility)
- Better CHIPS detection and handling for older browsers
- Optional compression for large cookie sets
- Import/export filters (by domain, date, etc.)

## Contact & Support

For browser compatibility issues, check:
- Chrome Extension API docs: https://developer.chrome.com/docs/extensions/
- Chrome cookies API: https://developer.chrome.com/docs/extensions/reference/api/cookies

Report extension-specific issues in the project repository.
