const express = require("express");
const mongoose = require("mongoose");
const dotenv = require("dotenv");
const authRoutes = require("./src/routes/authRoutes");

dotenv.config();


const app = express();
app.use(express.json());
app.use("/api/auth",authRoutes);

app.get("/", (req, res) => {
  res.send("Hello World");
});

app.post("/signup",(req,res)=>{
    console.log(req.body);
    res.send("Signup Api Working");
});


mongoose.connect(process.env.MONGO_URI)
  .then(() => {
    console.log("MongoDB connected");

    app.listen(5000, () => {
      console.log("Server running on port 5000");
    });
  })
  .catch((err) => {
    console.log("DB connection failed:", err);
  });
