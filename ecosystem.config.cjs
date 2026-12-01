// PM2 process for FlopShop on okhrang.core. Bound to localhost; nginx fronts it.
module.exports = {
  apps: [
    {
      name: "flopshop",
      cwd: "/srv/flopshop",
      script: "node_modules/next/dist/bin/next",
      args: "start -p 3050 -H 127.0.0.1",
      env: { NODE_ENV: "production", NODE_OPTIONS: "--max-http-header-size=65536" },
      max_memory_restart: "600M",
      time: true,
    },
  ],
};
