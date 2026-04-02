sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/m/MessageToast",
  "sap/m/MessageBox",
  "sap/m/Dialog",
  "sap/m/List",
  "sap/m/StandardListItem",
  "sap/m/CustomListItem",
  "sap/m/Button",
  "sap/m/Input",
  "sap/m/TextArea",
  "sap/m/Select",
  "sap/m/SelectDialog",
  "sap/m/Switch",
  "sap/m/VBox",
  "sap/m/HBox",
  "sap/m/Text",
  "sap/m/Label",
  "sap/m/FormattedText",
  "sap/m/ObjectStatus",
  "sap/ui/core/Item",
  "sap/ui/model/json/JSONModel",
  "sap/ui/model/Filter",
  "sap/ui/model/FilterOperator",
  "sap/ui/model/Sorter"
], function (Controller, MessageToast, MessageBox, Dialog, List, StandardListItem,
  CustomListItem, Button, Input, TextArea, Select, SelectDialog, Switch, VBox, HBox, Text, Label,
  FormattedText, ObjectStatus, Item, JSONModel, Filter, FilterOperator, Sorter) {
  "use strict";

  const CAT = {
    "sap-abap": "SAP AI Core",
    "claude-anthropic": "Claude (Anthropic)",
    "openai-gpt": "OpenAI GPT",
    "gemini": "Google Gemini",
    "custom": "Custom"
  };

  function mkBtn(cfg) { return new Button(cfg); }
  function mkVBox(items, cls) { var v = new VBox({ items: items }); if (cls) v.addStyleClass(cls); return v; }
  function mkHBox(items, cls) { var v = new HBox({ items: items }); if (cls) v.addStyleClass(cls); return v; }
  function mkLbl(text, cls) { var l = new Label({ text: text }); if (cls) l.addStyleClass(cls); return l; }
  function mkTxt(text, cls) { var t = new Text({ text: text }); if (cls) t.addStyleClass(cls); return t; }
  function mkInput(cfg) { return new Input(cfg); }

  function i18n(oView, key) {
    var oBundle = oView.getModel("i18n");
    return oBundle ? oBundle.getResourceBundle().getText(key) : key;
  }

  return Controller.extend("sap.cap.ai.chat.controller.App", {

    onInit: function () {
      this._convId = null;
      this._model = null;
      this._streamInterval = null;
      this._settingsDlg = null;
      this._modelsDlg = null;
      this._modelsList = null;

      var oUi = new JSONModel({
        isStreaming: false, streamingText: "", selectedModelName: "",
        aiCoreConfig: { endpoint: "", resourceGroup: "default", token: "" },
        availableModels: [], oauth2Providers: [],
        userInfo: { id: "", name: "Loading...", email: "", roles: [] },
        darkMode: window.matchMedia("(prefers-color-scheme: dark)").matches,
        systemPrompt: "",
        temperature: 0.7,
        maxTokens: 2048,
        language: new URLSearchParams(window.location.search).get("sap-language") ||
          localStorage.getItem("ocai-language") ||
          sap.ui.getCore().getConfiguration().getLanguage() || "en"
      });
      this.getView().setModel(oUi, "ui");
      oUi.setProperty("/selectedModelName", i18n(this.getView(), "selectModel"));

      this._loadUserInfo();
      this._loadAICoreConfig();
      this._loadModels();
      this._loadOAuth2Providers();
      this._applyTheme();
      this._setupKeys();

      window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", this._applyTheme.bind(this));
    },

    _setupKeys: function () {
      var that = this;
      document.addEventListener("keydown", function (e) {
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); that.onSendMessage(); }
        else if ((e.ctrlKey || e.metaKey) && e.key === "n") { e.preventDefault(); that.onNewChat(); }
        else if (e.key === "Escape") { that._closeDlgs(); }
      });
    },

    _closeDlgs: function () {
      [this._settingsDlg, this._modelsDlg].forEach(function (d) { if (d && d.isOpen()) d.close(); });
    },

    _applyTheme: function () {
      var oUi = this.getView() && this.getView().getModel("ui");
      var bDark = oUi ? oUi.getProperty("/darkMode") : window.matchMedia("(prefers-color-scheme: dark)").matches;
      sap.ui.getCore().applyTheme(bDark ? "sap_horizon_dark" : "sap_horizon");
    },

    _loadUserInfo: function () {
      var oUi = this.getView().getModel("ui");
      fetch("/odata/v4/chat/getUserInfo()").then(function (r) { return r.json(); })
        .then(function (d) { oUi.setProperty("/userInfo", d.value || d); })
        .catch(function () { oUi.setProperty("/userInfo", { id: "local", name: "Local User", email: "", roles: [] }); });
    },

    _loadAICoreConfig: function () {
      var oUi = this.getView().getModel("ui");
      fetch("/odata/v4/chat/getAICoreConfig()").then(function (r) { return r.json(); })
        .then(function (d) { oUi.setProperty("/aiCoreConfig", d.value || d); })
        .catch(console.error);
    },

    _loadModels: function () {
      var that = this, oView = this.getView(), oUi = oView.getModel("ui");
      fetch("/odata/v4/chat/Models").then(function (r) { return r.json(); })
        .then(function (d) {
          var models = d.value || [];
          oUi.setProperty("/availableModels", models);
          if (models.length && !that._model) {
            that._model = models[0].modelKey;
            oUi.setProperty("/selectedModelName", models[0].name);
            var btn = oView.byId("modelSelectButton");
            if (btn) btn.setText(models[0].name);
          }
        }).catch(console.error);
    },

    _loadOAuth2Providers: function () {
      var oUi = this.getView().getModel("ui");
      fetch("/odata/v4/chat/OAuth2Providers").then(function (r) { return r.json(); })
        .then(function (d) { oUi.setProperty("/oauth2Providers", d.value || []); })
        .catch(console.error);
    },

    onNewChat: function () {
      this._convId = null;
      var oList = this.getView().byId("messageList");
      if (oList) oList.removeAllItems();
      var oInput = this.getView().byId("chatInput");
      if (oInput) oInput.setValue("");
      var oPage = this.getView().byId("chatPage");
      if (oPage) oPage.setTitle("");
      var oConvList = this.getView().byId("conversationList");
      if (oConvList) oConvList.removeSelections(true);
    },

    onConversationSelect: function (oEvent) {
      var oCtx = oEvent.getParameter("listItem").getBindingContext();
      var sId = oCtx.getProperty("ID");
      var sTitle = oCtx.getProperty("title");
      var sModelKey = oCtx.getProperty("model");
      var that = this;

      this._convId = sId;
      this.getView().byId("chatPage").setTitle(sTitle);

      if (sModelKey) {
        var oUi = this.getView().getModel("ui");
        var found = (oUi.getProperty("/availableModels") || []).find(function (m) { return m.modelKey === sModelKey; });
        if (found) {
          this._model = found.modelKey;
          oUi.setProperty("/selectedModelName", found.name);
          var btn = this.getView().byId("modelSelectButton");
          if (btn) btn.setText(found.name);
        }
      }

      var oList = this.getView().byId("messageList");
      oList.removeAllItems();

      this.getView().getModel().bindList("/Conversations('" + sId + "')/messages", null, [new Sorter("createdAt", false)])
        .requestContexts(0, 200).then(function (ctxs) {
          ctxs.forEach(function (c) {
            that._addMsg(c.getProperty("role"), c.getProperty("content"), c.getProperty("createdAt"), c.getProperty("ID"), c.getProperty("isEdited"));
          });
          that._scrollBottom();
        });
    },

    _md: function (s) {
      if (!s) return "";
      if (typeof marked !== "undefined" && typeof DOMPurify !== "undefined") {
        try { return DOMPurify.sanitize(marked.parse(s), { USE_PROFILES: { html: true } }); } catch (e) { }
      }
      return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>");
    },

    _addMsg: function (role, content, createdAt, msgId, isEdited) {
      var oList = this.getView().byId("messageList");
      var isUser = role === "user";
      var that = this;
      var time = createdAt ? new Date(createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";

      var oCopy = mkBtn({
        icon: "sap-icon://copy", type: "Transparent", tooltip: "Copy",
        press: function () { navigator.clipboard.writeText(content).then(function () { MessageToast.show("Copied!"); }).catch(function () { MessageToast.show("Copy failed"); }); }
      }).addStyleClass("ocaiActionBtn");

      var oEdit = mkBtn({
        icon: "sap-icon://edit", type: "Transparent", tooltip: "Edit",
        press: function () { that._editDlg(msgId, content); }
      }).addStyleClass("ocaiActionBtn");

      var oRegen = mkBtn({
        icon: "sap-icon://refresh", type: "Transparent", tooltip: "Regenerate",
        press: function () { that._regen(msgId); }
      }).addStyleClass("ocaiActionBtn");

      var oActions = mkHBox(isUser ? [oCopy, oEdit] : [oCopy, oRegen, oEdit], "ocaiMessageActions");
      oActions.setJustifyContent("End");

      var aMeta = [mkTxt(time, "ocaiTimestamp")];
      if (isEdited) aMeta.push(new ObjectStatus({ text: "edited", state: "Information" }).addStyleClass("sapUiTinyMarginBegin"));

      var oBubble = mkVBox([
        mkLbl(role, "ocaiRoleLabel").setDesign("Bold"),
        new FormattedText({ htmlText: this._md(content) }).addStyleClass("ocaiMessageText"),
        mkHBox(aMeta, "ocaiMessageMeta"),
        oActions
      ], "ocaiChatBubble " + (isUser ? "ocaiUserBubble" : "ocaiAssistantBubble"));

      oList.addItem(new CustomListItem({ content: [oBubble] }).addStyleClass("ocaiMessageRow"));
    },

    onSendMessage: function () {
      var oInput = this.getView().byId("chatInput");
      var sText = oInput.getValue().trim();
      if (!sText) return;
      var oUi = this.getView().getModel("ui");
      if (oUi.getProperty("/isStreaming")) return;
      if (!this._model) { MessageToast.show("Please select a model first"); return; }

      var that = this;
      oInput.setValue("");
      this._addMsg("user", sText, new Date().toISOString(), null, false);
      this._scrollBottom();
      oUi.setProperty("/isStreaming", true);
      oUi.setProperty("/streamingText", "");

      var oOData = this.getView().getModel();
      var oAct = oOData.bindContext("/sendMessage(...)");
      oAct.setParameter("conversationId", this._convId);
      oAct.setParameter("text", sText);
      oAct.setParameter("model", this._model);
      this._startStream();

      oAct.execute().then(function () {
        that._stopStream();
        var oCtx = oAct.getBoundContext();
        var convId = oCtx.getProperty("conversation_ID");
        if (!that._convId) { that._convId = convId; oOData.refresh(); }
        that._addMsg("assistant", oCtx.getProperty("content"), oCtx.getProperty("createdAt"), oCtx.getProperty("ID"), false);
        that._scrollBottom();
      }).catch(function (e) { that._stopStream(); MessageToast.show("Error: " + e.message); });
    },

    _startStream: function () {
      var oUi = this.getView().getModel("ui");
      var msgs = ["<i>Analyzing...</i>", "<i>Processing...</i>", "<i>Generating response...</i>", "<i>Almost ready...</i>"];
      var i = 0;
      this._streamInterval = setInterval(function () {
        if (i < msgs.length) oUi.setProperty("/streamingText", msgs[i++]);
      }, 700);
    },

    _stopStream: function () {
      if (this._streamInterval) { clearInterval(this._streamInterval); this._streamInterval = null; }
      var oUi = this.getView().getModel("ui");
      oUi.setProperty("/isStreaming", false);
      oUi.setProperty("/streamingText", "");
    },

    onStopStreaming: function () { this._stopStream(); MessageToast.show("Stopped"); },

    _scrollBottom: function () {
      var that = this;
      setTimeout(function () {
        var s = that.getView().byId("scrollContainer");
        if (s) s.scrollTo(0, 999999, 300);
      }, 150);
    },

    onSearchConversations: function (e) {
      var q = e.getParameter("newValue") || e.getParameter("value") || "";
      var b = this.getView().byId("conversationList").getBinding("items");
      b.filter(q ? [new Filter("title", FilterOperator.Contains, q)] : []);
    },

    onDeleteConversation: function (e) {
      e.stopPropagation();
      var oCtx = e.getSource().getParent().getParent().getParent().getBindingContext();
      var sId = oCtx.getProperty("ID"), sTitle = oCtx.getProperty("title"), that = this;
      MessageBox.confirm("Delete \"" + sTitle + "\"?", {
        onClose: function (a) {
          if (a !== MessageBox.Action.OK) return;
          that.getView().getModel().delete("/Conversations('" + sId + "')")
            .then(function () { MessageToast.show("Deleted"); if (that._convId === sId) that.onNewChat(); })
            .catch(function (err) { MessageToast.show("Error: " + err.message); });
        }
      });
    },

    onEditTitle: function (e) {
      e.stopPropagation();
      var oCtx = e.getSource().getParent().getParent().getParent().getBindingContext();
      var sId = oCtx.getProperty("ID"), that = this;
      var oInput = mkInput({ value: oCtx.getProperty("title"), width: "100%" });
      var oDlg = new Dialog({
        title: "Rename", contentWidth: "400px",
        content: [mkVBox([mkLbl("Title"), oInput], "sapUiSmallMargin")],
        beginButton: mkBtn({
          text: "Save", type: "Emphasized", press: function () {
            fetch("/odata/v4/chat/Conversations('" + sId + "')", {
              method: "PATCH",
              headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: oInput.getValue() })
            })
              .then(function () { MessageToast.show("Renamed"); that.getView().getModel().refresh(); oDlg.close(); })
              .catch(function (err) { MessageToast.show("Error: " + err.message); });
          }
        }),
        endButton: mkBtn({ text: "Cancel", press: function () { oDlg.close(); } })
      });
      this.getView().addDependent(oDlg);
      oDlg.open();
    },

    onExportConversation: function (e) {
      e.stopPropagation();
      var sId = e.getSource().getParent().getParent().getParent().getBindingContext().getProperty("ID");
      var oAct = this.getView().getModel().bindContext("/exportConversation(...)");
      oAct.setParameter("conversationId", sId);
      oAct.execute().then(function () {
        var sData = oAct.getBoundContext().getProperty("value");
        var url = URL.createObjectURL(new Blob([sData], { type: "application/json" }));
        var a = document.createElement("a"); a.href = url; a.download = "conv-" + sId.substring(0, 8) + ".json";
        a.click(); URL.revokeObjectURL(url); MessageToast.show("Exported");
      }).catch(function (err) { MessageToast.show("Export failed: " + err.message); });
    },

    onImportConversation: function () {
      var that = this;
      var fi = document.createElement("input"); fi.type = "file"; fi.accept = ".json";
      fi.onchange = function (e) {
        var f = e.target.files[0]; if (!f) return;
        var r = new FileReader();
        r.onload = function (ev) {
          var oAct = that.getView().getModel().bindContext("/importConversation(...)");
          oAct.setParameter("data", ev.target.result);
          oAct.execute().then(function () { MessageToast.show("Imported"); that.getView().getModel().refresh(); })
            .catch(function (err) { MessageToast.show("Import failed: " + err.message); });
        };
        r.readAsText(f);
      };
      fi.click();
    },

    _editDlg: function (msgId, content) {
      if (!msgId) return;
      var that = this;
      var oTA = new TextArea({ value: content, rows: 5, width: "100%" });
      var oDlg = new Dialog({
        title: "Edit Message", contentWidth: "500px",
        content: [mkVBox([oTA], "sapUiSmallMargin")],
        beginButton: mkBtn({
          text: "Save", type: "Emphasized", press: function () {
            var oAct = that.getView().getModel().bindContext("/editMessage(...)");
            oAct.setParameter("messageId", msgId); oAct.setParameter("newContent", oTA.getValue());
            oAct.execute().then(function () { MessageToast.show("Updated"); that.getView().getModel().refresh(); oDlg.close(); })
              .catch(function (err) { MessageToast.show("Error: " + err.message); });
          }
        }),
        endButton: mkBtn({ text: "Cancel", press: function () { oDlg.close(); } })
      });
      this.getView().addDependent(oDlg);
      oDlg.open();
    },

    _regen: function (msgId) {
      if (!msgId) return;
      var that = this;
      MessageBox.confirm("Regenerate this response?", {
        onClose: function (a) {
          if (a !== MessageBox.Action.OK) return;
          var oAct = that.getView().getModel().bindContext("/regenerateMessage(...)");
          oAct.setParameter("messageId", msgId);
          that.getView().byId("chatPage").setBusy(true);
          oAct.execute().then(function () {
            MessageToast.show("Regenerated"); that.getView().getModel().refresh();
            that.getView().byId("chatPage").setBusy(false);
          }).catch(function (err) { MessageToast.show("Error: " + err.message); that.getView().byId("chatPage").setBusy(false); });
        }
      });
    },

    onAvatarPress: function () {
      var info = this.getView().getModel("ui").getProperty("/userInfo");
      var oDlg = new Dialog({
        title: "User Information",
        content: [mkVBox([
          mkHBox([mkLbl("Name: "), mkTxt(info.name || "N/A")], "sapUiSmallMarginBottom"),
          mkHBox([mkLbl("Email: "), mkTxt(info.email || "N/A")], "sapUiSmallMarginBottom"),
          mkHBox([mkLbl("ID: "), mkTxt(info.id || "N/A")])
        ], "sapUiSmallMargin")],
        endButton: mkBtn({ text: "Close", press: function () { oDlg.close(); } })
      });
      this.getView().addDependent(oDlg);
      oDlg.open();
    },

    onSelectModel: function () {
      var oUi = this.getView().getModel("ui");
      var aModels = oUi.getProperty("/availableModels");
      if (!aModels || aModels.length === 0) {
        MessageToast.show("No models available. Check your configuration.");
        return;
      }
      var that = this;
      var oListModel = new JSONModel({ models: aModels });
      var oDlg = new SelectDialog({
        title: "Select AI Model",
        confirm: function (oEvent) {
          var oSel = oEvent.getParameter("selectedItem");
          if (oSel) {
            that._model = oSel.getDescription();
            oUi.setProperty("/selectedModelName", oSel.getTitle());
            var btn = that.getView().byId("modelSelectButton");
            if (btn) btn.setText(oSel.getTitle());
          }
        },
        search: function (oEvent) {
          var sVal = oEvent.getParameter("value");
          var oFilter = new Filter("name", FilterOperator.Contains, sVal);
          oEvent.getParameter("itemsBinding").filter([oFilter]);
        }
      });
      oListModel.setSizeLimit(500);
      oDlg.setModel(oListModel);
      oDlg.bindAggregation("items", {
        path: "/models",
        template: new StandardListItem({ title: "{name}", description: "{modelKey}", info: "{modelCategory}" })
      });
      this.getView().addDependent(oDlg);
      oDlg.open();
    },

    onOpenSettings: function () {
      if (this._settingsDlg) { this._settingsDlg.destroy(); this._settingsDlg = null; }
      this._settingsDlg = this._buildSettingsDlg();
      this.getView().addDependent(this._settingsDlg);
      this._settingsDlg.open();
    },

    _buildSettingsDlg: function () {
      var oUi = this.getView().getModel("ui"), that = this;
      var oDarkSwitch = new Switch({
        state: oUi.getProperty("/darkMode"),
        customTextOn: "ON",
        customTextOff: "OFF"
      });
      var oLang = new Select({
        width: "100%",
        selectedKey: oUi.getProperty("/language"),
        items: [
          new Item({ key: "en", text: "English" }),
          new Item({ key: "fr", text: "Français" }),
          new Item({ key: "de", text: "Deutsch" }),
          new Item({ key: "es", text: "Español" }),
          new Item({ key: "it", text: "Italiano" }),
          new Item({ key: "pt", text: "Português" }),
          new Item({ key: "ja", text: "日本語" }),
          new Item({ key: "zh_CN", text: "中文 (简体)" })
        ]
      });
      var oPrompt = new TextArea({
        value: oUi.getProperty("/systemPrompt"),
        rows: 3, width: "100%", placeholder: "System prompt (optional)"
      });
      var oTemp = mkInput({ value: String(oUi.getProperty("/temperature")), type: "Number", width: "100%" });
      var oMax = mkInput({ value: String(oUi.getProperty("/maxTokens")), type: "Number", width: "100%" });
      var oEp = mkInput({ value: "{ui>/aiCoreConfig/endpoint}", placeholder: "https://api.ai.prod.eu-central-1.aws.ml.hana.ondemand.com/...", width: "100%" });
      var oRg = mkInput({ value: "{ui>/aiCoreConfig/resourceGroup}", placeholder: "default", width: "100%" });
      var oTk = mkInput({ value: "{ui>/aiCoreConfig/token}", placeholder: "Bearer token (optional)", type: "Password", width: "100%" });
      var oDlg = new Dialog({
        title: i18n(that.getView(), "settings"), contentWidth: "520px",
        content: [mkVBox([
          mkLbl(i18n(that.getView(), "theme")),
          oDarkSwitch,
          mkLbl(i18n(that.getView(), "language")).addStyleClass("sapUiSmallMarginTop"),
          oLang,
          mkLbl(i18n(that.getView(), "systemPrompt")).addStyleClass("sapUiSmallMarginTop"),
          oPrompt,
          mkLbl(i18n(that.getView(), "temperature")).addStyleClass("sapUiSmallMarginTop"),
          oTemp,
          mkLbl(i18n(that.getView(), "maxTokens")).addStyleClass("sapUiSmallMarginTop"),
          oMax,
          mkLbl(i18n(that.getView(), "aiCoreEndpoint")).addStyleClass("sapUiSmallMarginTop"),
          oEp,
          mkLbl(i18n(that.getView(), "resourceGroup")).addStyleClass("sapUiSmallMarginTop"),
          oRg,
          mkLbl(i18n(that.getView(), "bearerToken")).addStyleClass("sapUiSmallMarginTop"),
          oTk
        ], "sapUiSmallMargin")],
        beginButton: mkBtn({
          text: i18n(that.getView(), "save"), type: "Emphasized", press: function () {
            oUi.setProperty("/darkMode", oDarkSwitch.getState());
            oUi.setProperty("/systemPrompt", oPrompt.getValue());
            oUi.setProperty("/temperature", parseFloat(oTemp.getValue()) || 0.7);
            oUi.setProperty("/maxTokens", parseInt(oMax.getValue()) || 2048);
            var sLang = oLang.getSelectedKey();
            oUi.setProperty("/language", sLang);
            localStorage.setItem("ocai-language", sLang);
            that._applyTheme();
            var oAct = that.getView().getModel().bindContext("/saveAICoreConfig(...)");
            oAct.setParameter("endpoint", oEp.getValue());
            oAct.setParameter("resourceGroup", oRg.getValue());
            oAct.setParameter("token", oTk.getValue());
            oAct.execute().then(function () {
              MessageToast.show("Settings saved");
              oDlg.close();
              var url = new URL(window.location.href);
              url.searchParams.set("sap-language", sLang);
              window.location.href = url.toString();
            }).catch(function () {
              MessageToast.show("Settings saved (local)");
              oDlg.close();
              var url = new URL(window.location.href);
              url.searchParams.set("sap-language", sLang);
              window.location.href = url.toString();
            });
          }
        }),
        endButton: mkBtn({ text: i18n(that.getView(), "cancel"), press: function () { oDlg.close(); } }),
        afterClose: function () { oDlg.destroy(); that._settingsDlg = null; }
      });
      oDlg.setModel(oUi, "ui");
      return oDlg;
    },

    onAddModel: function () {
      this._modelForm(null);
    },

    onOpenModels: function () {
      if (!this._modelsDlg) { this._modelsDlg = this._buildModelsDlg(); this.getView().addDependent(this._modelsDlg); }
      this._refreshModelsList();
      this._modelsDlg.open();
    },

    _buildModelsDlg: function () {
      var that = this;
      this._modelsList = new List({ noDataText: "No models configured", growing: true, growingThreshold: 20 });
      var oDlg = new Dialog({
        title: "Manage AI Models", contentWidth: "680px", contentHeight: "480px",
        content: [this._modelsList],
        beginButton: mkBtn({ text: "Add Model", type: "Emphasized", icon: "sap-icon://add", press: function () { that._modelForm(null); } }),
        endButton: mkBtn({ text: "Close", press: function () { oDlg.close(); } })
      });
      return oDlg;
    },

    _refreshModelsList: function () {
      var that = this, oList = this._modelsList;
      if (!oList) return;
      oList.removeAllItems();
      fetch("/odata/v4/chat/Models").then(function (r) { return r.json(); }).then(function (d) {
        (d.value || []).forEach(function (m) {
          oList.addItem(new CustomListItem({
            content: [
              mkHBox([
                mkVBox([
                  mkTxt(m.name).addStyleClass("ocaiModelName"),
                  mkTxt((CAT[m.modelCategory] || m.modelCategory) + " \u2022 " + m.modelKey).addStyleClass("ocaiModelMeta"),
                  mkTxt(m.deploymentUrl || "").addStyleClass("ocaiModelUrl")
                ]),
                mkHBox([
                  mkBtn({ icon: "sap-icon://edit", type: "Transparent", tooltip: "Edit", press: function () { that._modelForm(m); } }),
                  mkBtn({ icon: "sap-icon://test", type: "Transparent", tooltip: "Test Auth", press: function () { that._testAuth(m.ID); } }),
                  mkBtn({ icon: "sap-icon://delete", type: "Transparent", tooltip: "Delete", press: function () { that._delModel(m.ID, m.name); } })
                ])
              ]).setJustifyContent("SpaceBetween").setAlignItems("Center").setWidth("100%").addStyleClass("sapUiSmallMarginBeginEnd sapUiTinyMarginTopBottom")
            ]
          }));
        });
      }).catch(console.error);
    },

    _testAuth: function (sId) {
      var oAct = this.getView().getModel().bindContext("/testModelAuth(...)");
      oAct.setParameter("ID", sId);
      oAct.execute().then(function () {
        var msg = oAct.getBoundContext().getProperty("value");
        MessageBox.information(msg || "Test completed");
      }).catch(function (err) { MessageToast.show("Test failed: " + err.message); });
    },

    _delModel: function (sId, sName) {
      var that = this;
      MessageBox.confirm("Delete model \"" + sName + "\"?", {
        onClose: function (a) {
          if (a !== MessageBox.Action.OK) return;
          var oAct = that.getView().getModel().bindContext("/deleteModel(...)");
          oAct.setParameter("ID", sId);
          oAct.execute().then(function () {
            MessageToast.show("Model deleted"); that._refreshModelsList(); that._loadModels();
          }).catch(function (err) { MessageToast.show("Error: " + err.message); });
        }
      });
    },

    _modelForm: function (oModel) {
      var that = this, isEdit = !!oModel;
      var oProviders = this.getView().getModel("ui").getProperty("/oauth2Providers") || [];

      var oKey = mkInput({ value: oModel ? oModel.modelKey : "", placeholder: "e.g. gpt-4o", width: "100%", enabled: !isEdit });
      var oName = mkInput({ value: oModel ? oModel.name : "", placeholder: "Display name", width: "100%" });
      var oCat = new Select({
        width: "100%", selectedKey: oModel ? oModel.modelCategory : "sap-abap",
        items: Object.keys(CAT).map(function (k) { return new Item({ key: k, text: CAT[k] }); })
      });
      var oUrl = mkInput({ value: oModel ? oModel.deploymentUrl : "", placeholder: "https://...", width: "100%" });
      var oSys = new TextArea({ value: oModel ? (oModel.systemPrompt || "") : "", rows: 3, width: "100%", placeholder: "System prompt (optional)" });
      var oAuth = new Select({
        width: "100%", selectedKey: oModel ? oModel.authType : "bearer",
        items: [new Item({ key: "bearer", text: "Bearer Token" }), new Item({ key: "oauth2", text: "OAuth2 Client Credentials" }), new Item({ key: "none", text: "No Authentication" })]
      });
      var oTokenUrl = mkInput({ value: oModel ? (oModel.tokenUrl || "") : "", placeholder: "OAuth2 Token URL", width: "100%" });
      var oClientId = mkInput({ value: oModel ? (oModel.clientId || "") : "", placeholder: "Client ID", width: "100%" });
      var oSecret = mkInput({ value: "", placeholder: isEdit ? "Leave empty to keep current" : "Client Secret / API Key", type: "Password", width: "100%" });

      var oDlg = new Dialog({
        title: isEdit ? "Edit Model" : "Add Model", contentWidth: "580px",
        content: [mkVBox([
          mkLbl("Model Key *"), oKey,
          mkLbl("Display Name *").addStyleClass("sapUiSmallMarginTop"), oName,
          mkLbl("Category").addStyleClass("sapUiSmallMarginTop"), oCat,
          mkLbl("Deployment URL *").addStyleClass("sapUiSmallMarginTop"), oUrl,
          mkLbl("System Prompt").addStyleClass("sapUiSmallMarginTop"), oSys,
          mkLbl("Authentication").addStyleClass("sapUiSmallMarginTop"), oAuth,
          mkLbl("Token URL").addStyleClass("sapUiSmallMarginTop"), oTokenUrl,
          mkLbl("Client ID").addStyleClass("sapUiSmallMarginTop"), oClientId,
          mkLbl(isEdit ? "Client Secret (leave blank to keep)" : "Client Secret / API Key").addStyleClass("sapUiSmallMarginTop"), oSecret
        ], "sapUiSmallMargin")],
        beginButton: mkBtn({
          text: isEdit ? "Update" : "Create", type: "Emphasized", press: function () {
            if (!oKey.getValue() || !oName.getValue() || !oUrl.getValue()) {
              MessageToast.show("Model Key, Name and URL are required"); return;
            }
            var params = {
              key: oKey.getValue(), name: oName.getValue(), modelCategory: oCat.getSelectedKey(),
              deploymentUrl: oUrl.getValue(), systemPrompt: oSys.getValue(),
              authType: oAuth.getSelectedKey(), tokenUrl: oTokenUrl.getValue(),
              clientId: oClientId.getValue(), clientSecret: oSecret.getValue(),
              temperature: 0.7, maxTokens: 2000, topP: 1.0, frequencyPenalty: 0.0, presencePenalty: 0.0
            };
            var actionName = isEdit ? "/updateModel(...)" : "/createModel(...)";
            var oAct = that.getView().getModel().bindContext(actionName);
            if (isEdit) oAct.setParameter("ID", oModel.ID);
            Object.keys(params).forEach(function (k) { oAct.setParameter(k, params[k]); });
            oAct.execute().then(function () {
              MessageToast.show(isEdit ? "Model updated" : "Model created");
              that._refreshModelsList(); that._loadModels(); oDlg.close();
            }).catch(function (err) { MessageToast.show("Error: " + err.message); });
          }
        }),
        endButton: mkBtn({ text: "Cancel", press: function () { oDlg.close(); } })
      });
      this.getView().addDependent(oDlg);
      oDlg.open();
    }

  });
});
