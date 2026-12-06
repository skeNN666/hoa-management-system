// Worker дээр node:sqlite хэрэггүй (үргэлж D1). Bundle-д орохгүйн тулд wrangler alias.
module.exports = {
  DatabaseSync: class {
    constructor() {
      throw new Error('node:sqlite Worker дээр ажиллахгүй — D1 (DB) binding шалгана уу');
    }
  },
};
