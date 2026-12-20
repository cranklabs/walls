# Changelog

## [1.17.0](https://github.com/cranklabs/walls/compare/v1.16.1...v1.17.0) (2026-12-20)


### Features

* **auth:** improve sign-in error display with state_not_found and issue reporting ([#106](https://github.com/cranklabs/walls/issues/106)) ([7bf3127](https://github.com/cranklabs/walls/commit/7bf312778c5b7fb8217371b072dddcc16e264974))
* **gallery:** add optional list view toggle with persisted view mode ([#108](https://github.com/cranklabs/walls/issues/108)) ([14b31bd](https://github.com/cranklabs/walls/commit/14b31bd601599b1f61346a21d2d57c3176b1c93d))
* **navbar:** consolidate signed-in controls into account menu and fix repo link ([#107](https://github.com/cranklabs/walls/issues/107)) ([0150e90](https://github.com/cranklabs/walls/commit/0150e905c040fe44faad4e068b19b3782c6296e2))
* **settings:** allow adjusting default visibility for new wallpapers ([#105](https://github.com/cranklabs/walls/issues/105)) ([00f56ce](https://github.com/cranklabs/walls/commit/00f56ce61dfd9863b0ef2a658fb32cf358da8e0a))

## [1.16.1](https://github.com/cranklabs/walls/compare/v1.16.0...v1.16.1) (2026-12-15)


### Bug Fixes

* **security:** block SSRF and bound streaming fetch in uploadFileUsingUrl ([#99](https://github.com/cranklabs/walls/issues/99)) ([145d363](https://github.com/cranklabs/walls/commit/145d363cd5f07ac85665d245dda70eee12fa1332))
* **security:** prevent email enumeration and rate-limit invite requests ([#95](https://github.com/cranklabs/walls/issues/95)) ([c798999](https://github.com/cranklabs/walls/commit/c7989999c5c31a9ea3ca444f034808e66d63bf51))
* **security:** restrict image resize parameters and prevent enlargement DoS ([#96](https://github.com/cranklabs/walls/issues/96)) ([10a4f27](https://github.com/cranklabs/walls/commit/10a4f2717e0cc61b8ad1ab712eaca8704928441d))
* **security:** run containers as non-root and add HTTP security headers ([#100](https://github.com/cranklabs/walls/issues/100)) ([f335bfb](https://github.com/cranklabs/walls/commit/f335bfb05ad255ce529c08aac9ad88923c038c4f))
* **security:** sanitize wallpaper filenames, validate uploads, and strip image metadata ([#98](https://github.com/cranklabs/walls/issues/98)) ([37e3b42](https://github.com/cranklabs/walls/commit/37e3b42f5cdc20f3ed19a808423ec7df80a9b513))


### Performance Improvements

* **db:** add composite indexes on walls_file hot query columns ([#102](https://github.com/cranklabs/walls/issues/102)) ([18c940d](https://github.com/cranklabs/walls/commit/18c940d93e84d14c4b120c3f050528cfcd8f00f7))
* **db:** eliminate redundant hot-path queries and settings race condition ([#103](https://github.com/cranklabs/walls/issues/103)) ([4d56196](https://github.com/cranklabs/walls/commit/4d561961eb5c9856ee5034860d5797954cc900cf))
* **pagination:** add cursor pagination for galleries, profiles, and admin tables ([#104](https://github.com/cranklabs/walls/issues/104)) ([915b552](https://github.com/cranklabs/walls/commit/915b55277e162008afca1acba88683345f9d3a2d))

## [1.16.0](https://github.com/cranklabs/walls/compare/v1.15.1...v1.16.0) (2026-12-14)


### Features

* add new Walls favicon and app icon kit ([#81](https://github.com/cranklabs/walls/issues/81)) ([26a00e1](https://github.com/cranklabs/walls/commit/26a00e1a93227205a107751f6b2fd3dce0157bd1))
* match Walls favicon to monochrome Clash Display UI ([#84](https://github.com/cranklabs/walls/issues/84)) ([d940d31](https://github.com/cranklabs/walls/commit/d940d310aabbd09b147d93b9ae20a243b325cb63))
* switch Walls favicon to monochrome Masonry Wallpaper Grid mark ([#94](https://github.com/cranklabs/walls/issues/94)) ([5c2d382](https://github.com/cranklabs/walls/commit/5c2d3824e81fa0cd9f0ce3b8ebe573058e6b48cc))

## [1.15.1](https://github.com/cranklabs/walls/compare/v1.15.0...v1.15.1) (2026-12-10)


### Bug Fixes

* **deps:** patch cross-spawn and minimatch vulnerabilities ([#78](https://github.com/cranklabs/walls/issues/78)) ([51e34d5](https://github.com/cranklabs/walls/commit/51e34d544a1af665ae96ccfd8c5be81312846740)), closes [#77](https://github.com/cranklabs/walls/issues/77)

## [1.15.0](https://github.com/cranklabs/walls/compare/v1.14.0...v1.15.0) (2026-12-06)


### Features

* move sharing options into a Share dialog ([#75](https://github.com/cranklabs/walls/issues/75)) ([137e067](https://github.com/cranklabs/walls/commit/137e067faafc5005b357bec9ec32477815267dd5)), closes [#74](https://github.com/cranklabs/walls/issues/74)

## [1.14.0](https://github.com/cranklabs/walls/compare/v1.13.1...v1.14.0) (2026-11-29)


### Features

* add schema and access policy for sharing, hearts, views and avatars ([#68](https://github.com/cranklabs/walls/issues/68)) ([c7900bc](https://github.com/cranklabs/walls/commit/c7900bcaf20faf12a3622543f158ae10c2722d47))
* editable profile pictures and a refreshed profile page ([#73](https://github.com/cranklabs/walls/issues/73)) ([d30a3cb](https://github.com/cranklabs/walls/commit/d30a3cba7b9371b096526ad0870034a3666d092a))
* hearts for images ([#70](https://github.com/cranklabs/walls/issues/70)) ([0813355](https://github.com/cranklabs/walls/commit/0813355f78e52f97c53088201f9c57404342ce4a)), closes [#67](https://github.com/cranklabs/walls/issues/67)
* share links for images ([#71](https://github.com/cranklabs/walls/issues/71)) ([50ce549](https://github.com/cranklabs/walls/commit/50ce549c7105ef9d4fe905f4cad11c740d44f6bd)), closes [#65](https://github.com/cranklabs/walls/issues/65)
* show image view counts ([#72](https://github.com/cranklabs/walls/issues/72)) ([e2f4d8f](https://github.com/cranklabs/walls/commit/e2f4d8f1bec365f4d9f4f58a3626d07112bc0b11))

## [1.13.1](https://github.com/cranklabs/walls/compare/v1.13.0...v1.13.1) (2026-11-16)


### Bug Fixes

* **deps:** resolve open Dependabot security alerts ([#63](https://github.com/cranklabs/walls/issues/63)) ([65486a1](https://github.com/cranklabs/walls/commit/65486a11a2a604c5b4c8f9908ef7d59bb96a3321)), closes [#62](https://github.com/cranklabs/walls/issues/62)

## [1.13.0](https://github.com/cranklabs/walls/compare/v1.12.2...v1.13.0) (2026-11-14)


### Features

* password sign-in for existing members ([#60](https://github.com/cranklabs/walls/issues/60)) ([88c7161](https://github.com/cranklabs/walls/commit/88c7161a9b7d0cf864f62ddfb4932174b288c7da)), closes [#33](https://github.com/cranklabs/walls/issues/33)

## [1.12.2](https://github.com/cranklabs/walls/compare/v1.12.1...v1.12.2) (2026-11-13)


### Bug Fixes

* mobile layout of admin settings and the remix editor ([#58](https://github.com/cranklabs/walls/issues/58)) ([6a382d9](https://github.com/cranklabs/walls/commit/6a382d95970343d04789edea1bc37d8f8a4649b4)), closes [#57](https://github.com/cranklabs/walls/issues/57)

## [1.12.1](https://github.com/cranklabs/walls/compare/v1.12.0...v1.12.1) (2026-11-13)


### Bug Fixes

* mobile layout of the wall pages ([#55](https://github.com/cranklabs/walls/issues/55)) ([3370149](https://github.com/cranklabs/walls/commit/337014991b3d8a4e690d5b0e4c0fa03224437d51)), closes [#54](https://github.com/cranklabs/walls/issues/54)

## Changelog
