const mongoose = require("mongoose");

const receiptSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },

    imageUrl: String,
    rawText: String,
    ocrHtml: String,

    items: [
      {
        name: String,
        qty: Number,
        price: Number,
      },
    ],

    subTotal: Number,
    total: Number,

    date: Date,
    receiptNo: String,

    confidence: Number,
  },
  { timestamps: true },
);

module.exports = mongoose.model("Receipt", receiptSchema);
