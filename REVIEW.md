# MCPL Viewer follow-ups

## Before publication

- Register the Marketplace publisher ID and configure publishing credentials.
- Set the release version before publishing.
- Keep third-party copyright and license notices for reused code and reference files.
- Add final screenshots and a project-specific release workflow after publisher credentials are configured.
- Verify the packaged VSIX contains only the MCPL runtime files and required metadata.

## Product and engineering

- Review peak memory use when decoding very large MCPL files; particle records are currently held in memory.
- Expand tests against the local MCPL reference corpus without shipping that corpus in the VSIX.
- Document supported MCPL 3.0 record variants, units, and precision in the user-facing guide.

## Future features

- Add support for reading MCPL 2.0 files.
- Add the ability to edit particle data and save changes to MCPL files.
