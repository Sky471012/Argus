'use strict';

const mongoose = require('mongoose');

const organizationSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Organization', organizationSchema);
