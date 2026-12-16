// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// An image imported from code arrives as its address: the build puts the
// image itself into the bundle as a data URI.

declare module '*.png' {
  const address: string;
  export default address;
}
