module.exports = {
  apps: [
    {
      name: "nesting-frontend",
      script: "node_modules/.bin/vite",
      args: "--host 0.0.0.0",
      cwd: "./",
      watch: false
    },
    {
      name: "nesting-backend",
      script: "node_modules/.bin/tsx",
      args: "server.ts",
      cwd: "./",
       watch: false
    },
    {
      name: "json-manager",
      script: "node_modules/.bin/tsx",
      args: "json-server.ts",
      cwd: "./",
      watch: false
    }
  ]
};
