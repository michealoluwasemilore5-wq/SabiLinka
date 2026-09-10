# EmailJS Contact Configuration

The SabiLinka backend sends the Contact Us form using the exact template parameter names tested in EmailJS:

```js
emailjs.send("service_41z5j8l","template_2z0vl1v",{
  name: "Micheal",
  time: "Nrjrjdj",
  message: "Jejdjdj",
  title: "Jejejdj",
  email: "michealoluwasemilore5@gmail.com",
});
```

Production environment variables:
- `EMAILJS_SERVICE_ID=service_41z5j8l`
- `EMAILJS_TEMPLATE_ID=template_2z0vl1v`
- `EMAILJS_PUBLIC_KEY=<your EmailJS public key>`
- `EMAILJS_PRIVATE_KEY=<your EmailJS private/access token>` (if your EmailJS REST account requires it)
- `CONTACT_TO_EMAIL=sabilinka12@gmail.com`

The Contact Us EmailJS template should use exactly these variables: `name`, `time`, `message`, `title`, `email`. Configure the Gmail service/template recipient as `sabilinka12@gmail.com` and use the visitor's `email` as Reply-To if desired.
