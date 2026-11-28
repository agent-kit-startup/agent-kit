---
name: cursor-skills-php
description: Kit guidance for PHP (Laravel, Symfony, WordPress): PSR, strict types, escaping on output, prepared statements.
version: 0.2.0
category: language
---

# PHP (Laravel, Symfony, WordPress)

- **Standards:** PSR-12 style, PSR-4 autoloading, Composer for every dependency; commit `composer.lock` for applications.
- **Typed code:** `declare(strict_types=1)`, parameter and return types, static analysis (PHPStan or Psalm) at the level the repo sets.
- **Framework first.** Laravel and Symfony: container, validators or form requests, migrations. WordPress: hooks and filters, never edit core, nonces and capability checks on every action.
- **Security:** prepared statements only (`$wpdb->prepare` in WordPress), escape on output (`esc_html` and friends), validate input, `password_hash` for passwords, no secrets in the repo.
- **Errors:** exceptions, no `@` suppression, PSR-3 logging.
- **Tests:** PHPUnit or Pest; one failing test before a bug fix.
